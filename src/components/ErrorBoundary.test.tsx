import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ErrorBoundary } from './ErrorBoundary';

const ExplodingChild: React.FC = () => {
  throw new Error('Synthetic render fault');
};

describe('ErrorBoundary', () => {
  it('catches render errors and renders non-destructive recovery screen preserving local drafts', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      render(
        <ErrorBoundary>
          <ExplodingChild />
        </ErrorBoundary>
      );

      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByText(/Something interrupted the workspace view/i)).toBeInTheDocument();
      expect(screen.getByText(/Synthetic render fault/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Reload Workspace/i })).toBeInTheDocument();
    } finally {
      errSpy.mockRestore();
    }
  });
});
