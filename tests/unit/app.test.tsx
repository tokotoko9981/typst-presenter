import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App.tsx';

describe('App hash router scaffold', () => {
  beforeEach(() => {
    window.location.hash = '#/';
  });

  it('renders presenter shell at #/ and switches to audience shell at #/audience', async () => {
    render(<App />);
    expect(await screen.findByTestId('presenter-shell', undefined, { timeout: 10_000 })).toBeInTheDocument();

    act(() => {
      window.location.hash = '#/audience?session=demo-123';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

    expect(await screen.findByTestId('audience-shell', undefined, { timeout: 10_000 })).toBeInTheDocument();
  }, 15_000);

  it('handles empty hash, #/audience without query, #/audience/sub, unknown hash fallback, and unmount cleanup', async () => {
    window.location.hash = '';
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const { unmount } = render(<App />);
    expect(await screen.findByTestId('presenter-shell', undefined, { timeout: 10_000 })).toBeInTheDocument();

    act(() => {
      window.location.hash = '#/audience';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByTestId('audience-shell', undefined, { timeout: 10_000 })).toBeInTheDocument();

    act(() => {
      window.location.hash = '#/unknown/route';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByTestId('presenter-shell', undefined, { timeout: 10_000 })).toBeInTheDocument();

    act(() => {
      window.location.hash = '#/audience/sub';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByTestId('audience-shell', undefined, { timeout: 10_000 })).toBeInTheDocument();

    unmount();
    expect(removeSpy).toHaveBeenCalledWith('hashchange', expect.any(Function));
    removeSpy.mockRestore();
  }, 15_000);
});
