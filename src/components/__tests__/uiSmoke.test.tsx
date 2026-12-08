// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO } from '../../data/sampleDataset';
import { WhatIfControlPanel } from '../WhatIfControlPanel';
import { OrderEditorModal } from '../OrderEditorModal';
import App from '../../App';

afterEach(() => {
  cleanup();
});

describe('UI component smoke tests', () => {
  it('validates invalid What-If shift and downtime inputs inline without crashing', () => {
    const onScenarioChange = vi.fn();
    const onInjectRushPreset = vi.fn();

    render(
      <WhatIfControlPanel
        machines={DEFAULT_PLANT_DATASET.machines}
        materials={DEFAULT_PLANT_DATASET.materials}
        scenario={DEFAULT_SIMULATION_SCENARIO}
        onScenarioChange={onScenarioChange}
        onInjectRushPreset={onInjectRushPreset}
      />
    );

    const shiftInput = screen.getByLabelText('Regular Hours (1–24)');
    fireEvent.change(shiftInput, { target: { value: '-3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply Shift Policy' }));
    expect(screen.getByRole('alert').textContent).toContain('Regular shift hours must be between 1 and 24 hours.');
    expect(onScenarioChange).not.toHaveBeenCalled();

    const dtStart = screen.getByLabelText('Start Hour');
    const dtEnd = screen.getByLabelText('End Hour');
    fireEvent.change(dtStart, { target: { value: '10' } });
    fireEvent.change(dtEnd, { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Downtime Window' }));
    expect(screen.getByText(/End hour must be strictly greater than start hour/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '+ Line 1 Breakdown (3h–7h)' }));
    expect(onScenarioChange).toHaveBeenCalledTimes(1);
  });

  it('validates OrderEditorModal inputs inline and supports Escape key close', () => {
    const onClose = vi.fn();
    const onSave = vi.fn();

    render(
      <OrderEditorModal
        initialOrder={null}
        machines={DEFAULT_PLANT_DATASET.machines}
        materials={DEFAULT_PLANT_DATASET.materials}
        onClose={onClose}
        onSave={onSave}
      />
    );

    const batchesInput = screen.getByLabelText('Batch Size');
    fireEvent.change(batchesInput, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to Schedule' }));
    expect(screen.getByRole('alert').textContent).toContain('Batch size must be between 1 and 500.');
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.change(batchesInput, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to Schedule' }));
    expect(onSave).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders full App, switches dispatching rules with deltas, and resets cleanly', () => {
    window.localStorage.clear();
    render(<App />);

    expect(screen.getByText('Multi-Constraint Production Batch & Shift Conflict Resolver')).toBeTruthy();
    expect(screen.getByText('62.5%')).toBeTruthy();
    expect(screen.getAllByText(/78% Day 1 peak/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('radio', { name: 'Setup-Minimizing' }));
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.getByText(/Switched dispatching rule to SETUP_MIN/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Copy Handover Brief' }));
    expect(screen.getByText(/Shift handover summary/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Reset to Default' }));
    expect(screen.getByText('62.5%')).toBeTruthy();
    expect(screen.getByText(/Restored default plant dataset/)).toBeTruthy();

    const repoLink = screen.getByRole('link', { name: 'Source Repository' });
    expect(repoLink.getAttribute('target')).toBe('_blank');
    expect(repoLink.getAttribute('rel')).toBe('noopener noreferrer');
  });
});
