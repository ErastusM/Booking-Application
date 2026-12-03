import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/**
 * Admin console → Money → Subscriptions: each business's status, moving one
 * (a director, with a reason), and showing plans to businesses.
 */
const svc = vi.hoisted(() => ({ financeService: {} }));
const toast = vi.hoisted(() => vi.fn());
vi.mock('../services', () => svc);
vi.mock('./Toast', () => ({ useToast: () => toast }));

import SubscriptionsView from './SubscriptionsView';

const ROWS = [
    { provider: { _id: 'p1', name: 'Old Salon', email: 'old@x.na', createdAt: '2026-06-01T00:00:00Z' }, status: 'exempt', nextPriceCents: 0 },
    { provider: { _id: 'p2', name: 'New Cuts', email: 'new@x.na', createdAt: '2026-11-10T00:00:00Z' }, status: 'trialing', trialDaysLeft: 29, trialEndsAt: '2026-12-10T00:00:00Z', nextPriceCents: 6999 },
];

const axiosRes = (data) => ({ data: { success: true, data }, status: 200, statusText: 'OK', headers: {}, config: {}, request: {} });

beforeEach(() => {
    toast.mockReset();
    svc.financeService = {
        subscriptions: vi.fn().mockResolvedValue({ data: { data: { rows: ROWS, counts: { exempt: 1, trialing: 1 }, showToBusinesses: false, startedAt: '2026-11-11T00:00:00Z' } } }),
        // As axios answers: a response object, never a message.
        subscriptionTrial: vi.fn().mockResolvedValue(axiosRes({ status: 'trialing' })),
        subscriptionKeepFree: vi.fn().mockResolvedValue(axiosRes({ status: 'exempt' })),
        subscriptionVisibility: vi.fn().mockResolvedValue(axiosRes({ showToBusinesses: true })),
        subscriptionTest: vi.fn().mockResolvedValue(axiosRes({ status: 'trialing', testMode: true })),
    };
});

const TEST_ROW = {
    provider: { _id: 'p3', name: 'Bookplus Test', email: 'test@bookplus.pro', createdAt: '2026-11-20T00:00:00Z' },
    status: 'active', testMode: true, nextPriceCents: 7999, paidThrough: '2026-12-31T00:00:00Z', card: { brand: 'Visa', last4: '1111' },
};
const withRows = (rows) => svc.financeService.subscriptions.mockResolvedValue({ data: { data: { rows, counts: {}, showToBusinesses: false, cardsOn: true } } });

describe('SubscriptionsView', () => {
    it('lists each business with its status and what it would pay', async () => {
        render(<SubscriptionsView isDirector onLocked={vi.fn()} />);
        const rows = await screen.findAllByTestId('subscription-row');
        expect(rows[0]).toHaveTextContent('Old Salon');
        expect(rows[0]).toHaveTextContent('Kept free');
        expect(rows[0]).toHaveTextContent('Nothing');
        expect(rows[1]).toHaveTextContent('Free trial: 29 days left');
        expect(rows[1]).toHaveTextContent('N$69.99/month');
    });

    it('a director moves a business only with a reason', async () => {
        render(<SubscriptionsView isDirector onLocked={vi.fn()} />);
        const [old] = await screen.findAllByTestId('subscription-row');
        await userEvent.click(within(old).getByRole('button', { name: 'Start free trial' }));
        expect(svc.financeService.subscriptionTrial).not.toHaveBeenCalled();
        expect(toast).toHaveBeenCalledWith(expect.stringMatching(/reason/), 'error');

        await userEvent.type(screen.getByLabelText(/Reason/), 'Pilot business');
        await userEvent.click(within(old).getByRole('button', { name: 'Start free trial' }));
        expect(svc.financeService.subscriptionTrial).toHaveBeenCalledWith('p1', 'Pilot business');
        // The confirmation is text: the API response itself would crash the toast.
        expect(toast).toHaveBeenLastCalledWith('Free trial started', 'success');

        await userEvent.type(screen.getByLabelText(/Reason/), 'Go');
        await userEvent.click(screen.getByRole('button', { name: 'Show to businesses' }));
        expect(svc.financeService.subscriptionVisibility).toHaveBeenCalledWith(true, 'Go');
        expect(toast).toHaveBeenLastCalledWith('Shown to businesses', 'success');
    });

    it('finance without the director role sees no buttons', async () => {
        render(<SubscriptionsView isDirector={false} onLocked={vi.fn()} />);
        await screen.findAllByTestId('subscription-row');
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
        expect(screen.getByText('Only a director can change these.')).toBeInTheDocument();
    });

    it('a paying business shows its card (last 4 only) and paid-to date; the note follows the card switch', async () => {
        const paying = {
            provider: { _id: 'p3', name: 'Paid Spa', email: 'spa@x.na', createdAt: '2026-11-10T00:00:00Z' }, status: 'active', nextPriceCents: 6999,
            trialEndsAt: '2026-12-10T00:00:00Z', paidThrough: '2027-01-10T00:00:00Z', card: { brand: 'Visa', last4: '0002', expMonth: 12, expYear: 2030 },
        };
        svc.financeService.subscriptions.mockResolvedValue({ data: { data: { rows: [paying], counts: { active: 1 }, showToBusinesses: true, startedAt: '2026-11-11T00:00:00Z', cardsOn: true } } });
        render(<SubscriptionsView isDirector onLocked={vi.fn()} />);
        const [row] = await screen.findAllByTestId('subscription-row');
        expect(row).toHaveTextContent('Paying');
        expect(row).toHaveTextContent('Visa ending 0002, paid to 10 Jan 2027');
        expect(screen.getByText(/add a card to start their plan/)).toBeInTheDocument();
        expect(screen.queryByText(/Billing is not switched on yet/)).not.toBeInTheDocument();
    });

    it('a payment that failed, a paused plan, and flagged payments to check', async () => {
        const base = { createdAt: '2026-11-10T00:00:00Z' };
        const rows = [
            { provider: { _id: 'p4', name: 'Late Salon', email: 'l@x.na', ...base }, status: 'past_due', nextPriceCents: 6999, nextAttemptAt: '2027-01-11T00:00:00Z', graceEndsAt: '2027-01-17T00:00:00Z' },
            { provider: { _id: 'p5', name: 'Hidden Barber', email: 'h@x.na', ...base }, status: 'paused', nextPriceCents: 6999 },
        ];
        svc.financeService.subscriptions.mockResolvedValue({ data: { data: { rows, counts: { past_due: 1, paused: 1 }, showToBusinesses: true, cardsOn: true, flagged: 2 } } });
        render(<SubscriptionsView isDirector onLocked={vi.fn()} />);
        const [late, hidden] = await screen.findAllByTestId('subscription-row');
        expect(late).toHaveTextContent('Payment failed');
        expect(late).toHaveTextContent('Next try 11 Jan 2027, paused on 17 Jan 2027 if unpaid');
        expect(hidden).toHaveTextContent('Paused: unpaid');
        expect(screen.getByTestId('plan-payments-flagged')).toHaveTextContent('2 plan payments need checking at PayGate');
    });

    it('a director makes a business a test business, with a reason and a confirmation', async () => {
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        render(<SubscriptionsView isDirector onLocked={vi.fn()} />);
        const [, trial] = await screen.findAllByTestId('subscription-row');
        await userEvent.type(screen.getByLabelText(/Reason/), 'Live payment test');
        await userEvent.click(within(trial).getByRole('button', { name: 'Make test business' }));
        expect(window.confirm).toHaveBeenCalled();
        expect(svc.financeService.subscriptionTest).toHaveBeenCalledWith('p2', 'test-on', 'Live payment test');
        expect(toast).toHaveBeenLastCalledWith('Now a test business', 'success');
        window.confirm.mockRestore();
    });

    it('a test business: marked, and "Charge next month now" says what PayGate answered', async () => {
        withRows([TEST_ROW]);
        svc.financeService.subscriptionTest.mockResolvedValue({ data: { data: { result: 'declined' } } });
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        render(<SubscriptionsView isDirector onLocked={vi.fn()} />);
        const [row] = await screen.findAllByTestId('subscription-row');
        expect(row).toHaveTextContent('Test business');
        expect(within(row).getByRole('button', { name: 'Stop testing' })).toBeInTheDocument();
        expect(within(row).queryByRole('button', { name: 'End trial now' })).not.toBeInTheDocument();

        await userEvent.type(screen.getByLabelText(/Reason/), 'Monthly charge test');
        await userEvent.click(within(row).getByRole('button', { name: 'Charge next month now' }));
        expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('N$79.99'));
        expect(svc.financeService.subscriptionTest).toHaveBeenCalledWith('p3', 'charge-now', 'Monthly charge test');
        expect(toast).toHaveBeenCalledWith(expect.stringMatching(/declined/), 'success');
        window.confirm.mockRestore();
    });

    it('nothing is charged when the director says no', async () => {
        withRows([TEST_ROW]);
        vi.spyOn(window, 'confirm').mockReturnValue(false);
        render(<SubscriptionsView isDirector onLocked={vi.fn()} />);
        const [row] = await screen.findAllByTestId('subscription-row');
        await userEvent.type(screen.getByLabelText(/Reason/), 'x');
        await userEvent.click(within(row).getByRole('button', { name: 'Charge next month now' }));
        expect(svc.financeService.subscriptionTest).not.toHaveBeenCalled();
        window.confirm.mockRestore();
    });

    it('a test business on its trial can have the trial ended now', async () => {
        withRows([{ ...TEST_ROW, status: 'trialing', trialDaysLeft: 50, card: null }]);
        render(<SubscriptionsView isDirector onLocked={vi.fn()} />);
        const [row] = await screen.findAllByTestId('subscription-row');
        expect(within(row).getByRole('button', { name: 'End trial now' })).toBeInTheDocument();
        expect(within(row).queryByRole('button', { name: 'Charge next month now' })).not.toBeInTheDocument();
    });
});
