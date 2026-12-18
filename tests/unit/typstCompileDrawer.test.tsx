import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import {
  TypstCompileDrawer,
  type TypstCompileDrawerProps,
} from '../../src/features/presenter/components/TypstCompileDrawer.tsx';

function renderDrawer(overrides: Partial<TypstCompileDrawerProps> = {}) {
  const props: TypstCompileDrawerProps = {
    cliStatus: {
      available: false,
      version: null,
      path: null,
      source: 'auto',
      error: null,
    },
    typstBinaryPath: '',
    hostOs: 'windows',
    watchedPath: null,
    buildStatus: 'idle',
    lastDurationMs: null,
    diagnostics: [],
    rootDir: '',
    inputsText: '',
    fontPathsText: '',
    fonts: [],
    loadingFonts: false,
    onChangeRootDir: vi.fn(),
    onChangeInputsText: vi.fn(),
    onChangeFontPathsText: vi.fn(),
    onApplyTypstBinaryPath: vi.fn(),
    onPickTypstBinary: vi.fn(),
    onClearTypstBinaryPath: vi.fn(),
    onRefreshCli: vi.fn(),
    onPickTypstFile: vi.fn(),
    onRecompile: vi.fn(),
    onStopWatch: vi.fn(),
    onRefreshFonts: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };

  render(
    <I18nProvider>
      <TypstCompileDrawer {...props} />
    </I18nProvider>,
  );
  return props;
}

describe('TypstCompileDrawer custom binary path & OS install copy', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows OS-specific primary install command and copies it to clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    renderDrawer({ hostOs: 'macos' });
    expect(screen.getByTestId('typst-install-primary-command').textContent).toBe(
      'brew install typst',
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('typst-install-copy-primary'));
    });
    expect(writeText).toHaveBeenCalledWith('brew install typst');
  });

  it('applies custom binary path on Apply button or Enter, ignores IME Enter, and supports Browse/Clear', () => {
    const props = renderDrawer({ hostOs: 'windows' });

    const input = screen.getByTestId('typst-binary-path-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'C:\\Tools\\typst.exe' } });
    // Typing alone must not invoke apply per keystroke
    expect(props.onApplyTypstBinaryPath).not.toHaveBeenCalled();

    // IME composing Enter must be ignored
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true, keyCode: 229 });
    expect(props.onApplyTypstBinaryPath).not.toHaveBeenCalled();

    // Normal Enter applies draft path
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(props.onApplyTypstBinaryPath).toHaveBeenCalledWith('C:\\Tools\\typst.exe');

    // Browse button triggers native binary picker
    fireEvent.click(screen.getByTestId('typst-binary-browse-btn'));
    expect(props.onPickTypstBinary).toHaveBeenCalledTimes(1);

    // Clear button resets draft and triggers clear callback
    fireEvent.click(screen.getByTestId('typst-binary-clear-btn'));
    expect(props.onClearTypstBinaryPath).toHaveBeenCalledTimes(1);
    expect(input.value).toBe('');
  });

  it('renders custom source badge and custom binary validation error', () => {
    renderDrawer({
      typstBinaryPath: '/invalid/typst',
      cliStatus: {
        available: false,
        version: null,
        path: '/invalid/typst',
        source: 'custom',
        error: 'Custom Typst binary not found: /invalid/typst',
      },
    });

    expect(screen.getByTestId('typst-cli-source-badge')).toBeTruthy();
    expect(screen.getByTestId('typst-cli-error').textContent).toContain(
      'Custom Typst binary not found: /invalid/typst',
    );
  });

  it('shows localized re-auth guidance and Use Auto-Detect button instead of install commands on custom binary auth error', () => {
    const onClearTypstBinaryPath = vi.fn();
    renderDrawer({
      typstBinaryPath: 'C:\\Custom\\typst.exe',
      onClearTypstBinaryPath,
      cliStatus: {
        available: false,
        version: null,
        path: 'C:\\Custom\\typst.exe',
        source: 'custom',
        error:
          'Access denied: Custom Typst binary is not authorized; select it via Browse (C:\\Custom\\typst.exe)',
      },
    });

    const errBox = screen.getByTestId('typst-cli-error');
    expect(errBox.textContent).toMatch(/re-select this custom typst binary|再起動後はセキュリティのため/);
    expect(screen.queryByTestId('typst-install-primary-command')).toBeNull();

    fireEvent.click(screen.getByTestId('typst-binary-use-auto-btn'));
    expect(onClearTypstBinaryPath).toHaveBeenCalledTimes(1);
  });

  it('shows checking and applied feedback on Apply button and disables picker buttons while dialogs are opening', async () => {
    let resolveApply!: (val: TypstCompileDrawerProps['cliStatus']) => void;
    const onApplyTypstBinaryPath = vi.fn(
      () =>
        new Promise<TypstCompileDrawerProps['cliStatus']>((resolve) => {
          resolveApply = resolve;
        }),
    );

    renderDrawer({
      hostOs: 'windows',
      typstBinaryPath: 'C:\\Tools\\typst.exe',
      onApplyTypstBinaryPath,
    });

    const applyBtn = screen.getByTestId('typst-binary-apply-btn') as HTMLButtonElement;
    fireEvent.click(applyBtn);
    expect(applyBtn.disabled).toBe(true);
    expect(onApplyTypstBinaryPath).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveApply({
        available: true,
        version: 'typst 0.15.1',
        path: 'C:\\Tools\\typst.exe',
        source: 'custom',
        error: null,
      });
    });

    expect(applyBtn.disabled).toBe(false);
    expect(applyBtn.textContent).toMatch(/Applied|適用済/);

    cleanup();
    const onPickTypstBinary = vi.fn();
    const onPickTypstFile = vi.fn();
    renderDrawer({
      pickingBinary: true,
      pickingFile: true,
      onPickTypstBinary,
      onPickTypstFile,
    });

    const browseBtn = screen.getByTestId('typst-binary-browse-btn') as HTMLButtonElement;
    const openFileBtn = screen.getByTestId('typst-drawer-open-file-btn') as HTMLButtonElement;
    expect(browseBtn.disabled).toBe(true);
    expect(openFileBtn.disabled).toBe(true);
    fireEvent.click(browseBtn);
    fireEvent.click(openFileBtn);
    expect(onPickTypstBinary).not.toHaveBeenCalled();
    expect(onPickTypstFile).not.toHaveBeenCalled();
  });
});
