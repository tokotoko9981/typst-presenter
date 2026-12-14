import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');

function hasTypstCli(): boolean {
  try {
    execFileSync('typst', ['--version'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

describe('PR-6 i18n, Typst package, and documentation integrity', () => {
  it('keeps translations.en and translations.ja keys strictly identical', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const jaKeys = Object.keys(TRANSLATIONS.ja).sort();
    expect(enKeys).toEqual(jaKeys);

    // Removed unused keys must stay absent
    for (const removed of ['recentDecksBtn', 'prev', 'next', 'clock', 'exportMdBtn']) {
      expect(enKeys).not.toContain(removed);
      expect(jaKeys).not.toContain(removed);
    }
  });

  it('references typst/package/lib.typ in formatBulletTypstSingle (en/ja) and examples/lt-typst-presenter.typ', () => {
    expect(TRANSLATIONS.en.formatBulletTypstSingle).toContain('typst/package/lib.typ');
    expect(TRANSLATIONS.en.formatBulletTypstSingle).not.toContain('typst/presenter-notes.typ');
    expect(TRANSLATIONS.ja.formatBulletTypstSingle).toContain('typst/package/lib.typ');
    expect(TRANSLATIONS.ja.formatBulletTypstSingle).not.toContain('typst/presenter-notes.typ');

    const ltExample = readFileSync(
      path.join(projectRoot, 'examples', 'lt-typst-presenter.typ'),
      'utf8',
    );
    expect(ltExample).toContain('typst/package/lib.typ');
    expect(ltExample).not.toContain('#import \\"presenter-notes.typ\\"');

    const ltNotes = readFileSync(
      path.join(projectRoot, 'examples', 'lt-typst-presenter-notes.md'),
      'utf8',
    );
    expect(ltNotes).toContain('typst/package/lib.typ');
    expect(ltNotes).not.toContain('`presenter-notes.typ`');
  });

  it('includes type assert guards for duration and target in typst/package/lib.typ', () => {
    const libSrc = readFileSync(
      path.join(projectRoot, 'typst', 'package', 'lib.typ'),
      'utf8',
    );
    expect(libSrc).toMatch(/if\s+duration\s*!=\s*none[\s\S]*?assert\(/);
    expect(libSrc).toMatch(/if\s+target\s*!=\s*none[\s\S]*?assert\(/);
    expect(libSrc).toContain('presenter-config: `duration` must be an integer or float');
    expect(libSrc).toContain('speaker-note: `target` must be an integer or float');
  });

  it('has no hardcoded English Error strings remaining in useDeckLoader.ts and split deck modules', () => {
    const targetFiles = [
      path.join('src', 'features', 'presenter', 'hooks', 'useDeckLoader.ts'),
      path.join('src', 'features', 'presenter', 'hooks', 'deck', 'deckNotesHydration.ts'),
      path.join('src', 'features', 'presenter', 'hooks', 'deck', 'useDeckIngestion.ts'),
      path.join('src', 'features', 'presenter', 'hooks', 'deck', 'useDeckNavigation.ts'),
      path.join('src', 'features', 'presenter', 'hooks', 'deck', 'usePdfFileWatch.ts'),
    ];

    for (const relPath of targetFiles) {
      const loaderSrc = readFileSync(path.join(projectRoot, relPath), 'utf8');
      expect(loaderSrc, `${relPath} must not call setErrorMessage("Error:...")`).not.toMatch(
        /setErrorMessage\(\s*[`'"](?:Error:)/,
      );
      expect(loaderSrc, `${relPath}`).not.toContain('Error: PDF loaded, but failed to parse sidecar');
      expect(loaderSrc, `${relPath}`).not.toContain('Error: Failed to load invalid or corrupt PDF');
      expect(loaderSrc, `${relPath}`).not.toContain('Error: Failed to reload PDF');
      expect(loaderSrc, `${relPath}`).not.toContain('Error: Failed to open launch PDF');
      expect(loaderSrc, `${relPath}`).not.toContain('Error: Failed to restore recent deck');
      expect(loaderSrc, `${relPath}`).not.toContain('Error: Failed to read PDF file');
      expect(loaderSrc, `${relPath}`).not.toContain('Error: Failed to read notes file');
    }
  });

  it('uses readingTimeAppliedToast via translations for both locales in useSpeakerNotes.ts', () => {
    expect(TRANSLATIONS.en.readingTimeAppliedToast).toContain('{count}');
    expect(TRANSLATIONS.ja.readingTimeAppliedToast).toContain('{count}');
    const notesHookSrc = readFileSync(
      path.join(projectRoot, 'src', 'features', 'presenter', 'hooks', 'useSpeakerNotes.ts'),
      'utf8',
    );
    expect(notesHookSrc).toContain("t.readingTimeAppliedToast.replace('{count}'");
    expect(notesHookSrc).not.toContain('目標時間の自動見積もりを ${appliedCount}');
  });

  it('forbids "notes" (case-insensitive) in non-notes-body English *Aria keys', () => {
    const ariaEntries = Object.entries(TRANSLATIONS.en).filter(([key]) =>
      key.endsWith('Aria'),
    );
    expect(ariaEntries.length).toBeGreaterThan(0);
    for (const [key, value] of ariaEntries) {
      expect(value.toLowerCase(), `translations.en.${key} must not contain "notes"`).not.toContain(
        'notes',
      );
    }
  });

  it('keeps DESIGN.md, docs/DESKTOP_RELEASE.md, and README.md aligned with implementation and CI', () => {
    const designDoc = readFileSync(path.join(projectRoot, 'DESIGN.md'), 'utf8');
    expect(designDoc).toContain('--tp-bg-hover');
    expect(designDoc).not.toContain('`BLACKOUT` Red');
    expect(designDoc).toContain('`BLACKOUT`・`WHITEOUT` Amber');

    const releaseDoc = readFileSync(
      path.join(projectRoot, 'docs', 'DESKTOP_RELEASE.md'),
      'utf8',
    );
    expect(releaseDoc).toContain('is_any_window_fullscreen');

    const readmeDoc = readFileSync(path.join(projectRoot, 'README.md'), 'utf8');
    expect(readmeDoc).toContain('Node 22');
    expect(readmeDoc).not.toContain('Node 24');
  });
});

describe.runIf(hasTypstCli())('typst/package/lib.typ runtime type assertions', () => {
  it('fails compilation with a clear message when duration or target has an invalid type', () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'tp-lib-assert-'));
    try {
      copyFileSync(
        path.join(projectRoot, 'typst', 'package', 'lib.typ'),
        path.join(tmpDir, 'lib.typ'),
      );

      // Invalid duration (string instead of int/float)
      const badDurationPath = path.join(tmpDir, 'bad-duration.typ');
      writeFileSync(
        badDurationPath,
        [
          '#import "lib.typ": enable-presenter-notes, presenter-config',
          '#show: enable-presenter-notes',
          '#presenter-config(duration: "10")',
          '= Slide',
        ].join('\n'),
        'utf8',
      );
      let durationErr = '';
      try {
        execFileSync('typst', ['compile', badDurationPath, path.join(tmpDir, 'bad-d.pdf')], {
          stdio: 'pipe',
        });
      } catch (err) {
        const stderrBuf = (err as { stderr?: Buffer }).stderr;
        durationErr = stderrBuf ? stderrBuf.toString('utf8') : '';
      }
      expect(durationErr).toContain('presenter-config: `duration` must be an integer or float');

      // Invalid target (string instead of int/float)
      const badTargetPath = path.join(tmpDir, 'bad-target.typ');
      writeFileSync(
        badTargetPath,
        [
          '#import "lib.typ": enable-presenter-notes, speaker-note',
          '#show: enable-presenter-notes',
          '= Slide',
          '#speaker-note(target: "30")[Note]',
        ].join('\n'),
        'utf8',
      );
      let targetErr = '';
      try {
        execFileSync('typst', ['compile', badTargetPath, path.join(tmpDir, 'bad-t.pdf')], {
          stdio: 'pipe',
        });
      } catch (err) {
        const stderrBuf = (err as { stderr?: Buffer }).stderr;
        targetErr = stderrBuf ? stderrBuf.toString('utf8') : '';
      }
      expect(targetErr).toContain('speaker-note: `target` must be an integer or float');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 30_000);
});
