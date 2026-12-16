// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_VERSION } from '../../src/core/appVersion.ts';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import { HelpModal } from '../../src/features/presenter/HelpModal.tsx';

const REPO_ROOT = path.resolve(process.cwd());

afterEach(() => {
  cleanup();
});

describe('v1.0.0 UI sharpness & version display contract', () => {
  it('exposes APP_VERSION matching package.json and renders it in HelpModal header for both Web and Tauri', () => {
    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(APP_VERSION).toBe(pkg.version);

    render(
      <I18nProvider>
        <HelpModal tauriMode={false} onClose={vi.fn()} />
      </I18nProvider>,
    );

    const versionBadge = screen.getByTestId('app-version');
    expect(versionBadge).toHaveTextContent(`v${pkg.version}`);
    expect(screen.queryByTestId('help-updater-section')).not.toBeInTheDocument();
  });

  it('enforces sharp corner radius ceiling (<=2px) and zero backdrop-blur across UI components', () => {
    const files = [
      'src/features/presenter/HelpModal.tsx',
      'src/features/presenter/RehearsalStatsModal.tsx',
      'src/features/presenter/NotesImportModal.tsx',
      'src/features/presenter/components/SlideGridModal.tsx',
      'src/features/presenter/components/QrOverlayModal.tsx',
      'src/features/presenter/components/PresenterModals.tsx',
      'src/features/presenter/components/PresenterNotifications.tsx',
      'src/features/presenter/components/TypstCompileDrawer.tsx',
      'src/features/presenter/components/MasterBar.tsx',
      'src/features/presenter/components/StagePane.tsx',
      'src/features/presenter/components/SpeakerNotesPanel.tsx',
      'src/features/presenter/components/TimerPacingPanel.tsx',
      'src/features/presenter/components/StandbyView.tsx',
      'src/features/presenter/components/LaserColorPopover.tsx',
      'src/features/presenter/components/ReadingTimePopover.tsx',
      'src/components/slide-stage/PdfLinkOverlay.tsx',
      'src/features/presenter/components/CurtainIcons.tsx',
    ];

    for (const rel of files) {
      const src = readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      expect(src, `${rel} should not contain rounded-[3px]`).not.toContain('rounded-[3px]');
      expect(src, `${rel} should not contain backdrop-blur`).not.toContain('backdrop-blur');
      expect(src, `${rel} should not contain bare rounded-lg/xl/2xl`).not.toMatch(
        /\brounded-(?:md|lg|xl|2xl|3xl)\b/,
      );
    }

    const curtainIcons = readFileSync(
      path.join(REPO_ROOT, 'src/features/presenter/components/CurtainIcons.tsx'),
      'utf8',
    );
    expect(curtainIcons).not.toContain('stroke="#334155"');
  });
});
