import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pdfjsLegacy from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { PdfEngine, type PdfJsLike } from '../../src/core/pdf/PdfEngine.ts';
import { parseTypstDiagnostics } from '../../src/core/typst/typstDiagnostics.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');
const startersDir = path.join(projectRoot, 'examples', 'starters');

function hasTypstCli(): boolean {
  try {
    execFileSync('typst', ['--version'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

function shouldRunPreviewPackageTests(): boolean {
  return process.env.CI === 'true' || process.env.TYPST_TEST_PREVIEW === '1';
}

async function compileAndLoadStarter(starterFileName: string) {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'tp-starter-int-'));
  const typPath = path.join(startersDir, starterFileName);
  const pdfPath = path.join(tmpDir, `${starterFileName.replace(/\.typ$/, '')}.pdf`);

  try {
    execFileSync(
      'typst',
      ['compile', '--root', projectRoot, '--diagnostic-format', 'short', typPath, pdfPath],
      { stdio: 'pipe' },
    );

    const pdfBytes = readFileSync(pdfPath);
    const ab = pdfBytes.buffer.slice(
      pdfBytes.byteOffset,
      pdfBytes.byteOffset + pdfBytes.byteLength,
    );
    const engine = new PdfEngine({
      pdfjs: pdfjsLegacy as unknown as PdfJsLike,
      disableWorker: true,
    });
    const meta = await engine.loadDeck(ab, path.basename(pdfPath));
    await engine.destroy();
    return meta;
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}


describe('Typst Universe package structure (typst/package/)', () => {
  const pkgDir = path.join(projectRoot, 'typst', 'package');

  it('contains valid typst.toml, standalone lib.typ, README, LICENSE, template, and compat shim', () => {
    const tomlPath = path.join(pkgDir, 'typst.toml');
    const libPath = path.join(pkgDir, 'lib.typ');
    const readmePath = path.join(pkgDir, 'README.md');
    const licensePath = path.join(pkgDir, 'LICENSE');
    const templatePath = path.join(pkgDir, 'template', 'main.typ');
    const shimPath = path.join(projectRoot, 'typst', 'presenter-notes.typ');

    for (const f of [tomlPath, libPath, readmePath, licensePath, templatePath, shimPath]) {
      expect(existsSync(f)).toBe(true);
    }

    const toml = readFileSync(tomlPath, 'utf8');
    expect(toml).toContain('name = "presenter-notes"');
    expect(toml).toContain('entrypoint = "lib.typ"');
    expect(toml).toContain('compiler = "0.14.0"');
    expect(toml).toContain('license = "MIT"');

    // Typst Universe forbids parent-directory imports outside package root
    const libSrc = readFileSync(libPath, 'utf8');
    expect(libSrc).not.toMatch(/#import\s+"\.\.\//);
    expect(libSrc).toContain('pdf.attach(');

    const templateSrc = readFileSync(templatePath, 'utf8');
    expect(templateSrc).toContain('@preview/presenter-notes:0.1.0');

    const shimSrc = readFileSync(shimPath, 'utf8');
    expect(shimSrc).toContain('#import "package/lib.typ":');
  });
});

describe('Typst starter templates (static validation)', () => {
  it('provides plain, Polylux, and Touying single-file starters with safe imports', () => {
    const plainPath = path.join(startersDir, 'plain-starter.typ');
    const polyluxPath = path.join(startersDir, 'polylux-starter.typ');
    const touyingPath = path.join(startersDir, 'touying-starter.typ');

    expect(existsSync(plainPath)).toBe(true);
    expect(existsSync(polyluxPath)).toBe(true);
    expect(existsSync(touyingPath)).toBe(true);

    const plainSrc = readFileSync(plainPath, 'utf8');
    const polyluxSrc = readFileSync(polyluxPath, 'utf8');
    const touyingSrc = readFileSync(touyingPath, 'utf8');

    for (const src of [plainSrc, polyluxSrc, touyingSrc]) {
      expect(src).toContain('presenter-notes.typ');
      expect(src).toContain('#show: enable-presenter-notes');
      expect(src).toContain('#presenter-config(');
    }

    // Plain starter must stay completely offline-ready with zero @preview imports
    expect(plainSrc).not.toContain('@preview/');
    expect(polyluxSrc).toContain('@preview/polylux:');
    expect(touyingSrc).toContain('@preview/touying:');
    // Touying defines its own #speaker-note; starter must alias our helper to avoid collision
    expect(touyingSrc).toMatch(/speaker-note\s+as\s+tp-note/);
  });
});

describe.runIf(hasTypstCli())('Typst 0.15+ helper integration (typst/presenter-notes.typ)', () => {
  it('compiles single-file .typ with embedded notes/targets/QR and extracts via PdfEngine, plus parses syntax errors', async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'tp-helper-int-'));
    const helperDest = path.join(tmpDir, 'presenter-notes.typ');
    const typPath = path.join(tmpDir, 'deck.typ');
    const pdfPath = path.join(tmpDir, 'deck.pdf');

    try {
      mkdirSync(path.join(tmpDir, 'package'), { recursive: true });
      copyFileSync(path.join(projectRoot, 'typst', 'presenter-notes.typ'), helperDest);
      copyFileSync(
        path.join(projectRoot, 'typst', 'package', 'lib.typ'),
        path.join(tmpDir, 'package', 'lib.typ'),
      );
      const validTyp = [
        '#import "presenter-notes.typ": enable-presenter-notes, presenter-config, speaker-note',
        '#show: enable-presenter-notes',
        '#presenter-config(duration: 15, last-minutes: 3, end-time: "16:45", qr-url: "https://example.com/qa", qr-label: "Q&A")',
        '= Slide 1',
        '#speaker-note(target: 40)[Opening *point*]',
        '#pagebreak()',
        '= Slide 2',
        '#speaker-note(target: 80, "Plain note two")',
      ].join('\n');

      writeFileSync(typPath, validTyp, 'utf8');
      execFileSync(
        'typst',
        ['compile', '--diagnostic-format', 'short', typPath, pdfPath],
        { stdio: 'pipe' },
      );

      const pdfBytes = readFileSync(pdfPath);
      const ab = pdfBytes.buffer.slice(
        pdfBytes.byteOffset,
        pdfBytes.byteOffset + pdfBytes.byteLength,
      );
      const engine = new PdfEngine({
        pdfjs: pdfjsLegacy as unknown as PdfJsLike,
        disableWorker: true,
      });
      const meta = await engine.loadDeck(ab, 'deck.pdf');
      await engine.destroy();

      expect(meta.numPages).toBe(2);
      expect(meta.extractedNotes[1]).toBe('Opening point');
      expect(meta.extractedNotes[2]).toBe('Plain note two');
      expect(meta.extractedSlideTargets).toEqual({ 1: 40, 2: 80 });
      expect(meta.extractedPdfpcConfig).toMatchObject({
        durationMinutes: 15,
        lastMinutes: 3,
        endTimeHHMM: '16:45',
        qrUrl: 'https://example.com/qa',
        qrLabel: 'Q&A',
      });

      // Verify intentional syntax error produces short diagnostics while previous PDF remains intact
      const brokenTyp = `${validTyp}\n#let broken = (1 +`;
      writeFileSync(typPath, brokenTyp, 'utf8');
      let capturedStderr = '';
      try {
        execFileSync(
          'typst',
          ['compile', '--diagnostic-format', 'short', typPath, path.join(tmpDir, 'broken.pdf')],
          { stdio: 'pipe' },
        );
      } catch (err) {
        const stderrBuf = (err as { stderr?: Buffer }).stderr;
        capturedStderr = stderrBuf ? stderrBuf.toString('utf8') : '';
      }
      const diags = parseTypstDiagnostics(capturedStderr);
      expect(diags.length).toBeGreaterThan(0);
      expect(diags[0]?.severity).toBe('error');
      expect(diags[0]?.line).toBeGreaterThan(0);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 30_000);

  it('compiles examples/starters/plain-starter.typ offline and extracts notes, targets, and QR config', async () => {
    const meta = await compileAndLoadStarter('plain-starter.typ');

    expect(meta.numPages).toBe(3);
    expect(meta.extractedNotes[1]).toContain('standard Typst');
    expect(meta.extractedNotes[2]).toContain('#presenter-config');
    expect(meta.extractedNotes[3]).toContain('Press Q');
    expect(meta.extractedSlideTargets).toEqual({ 1: 30, 2: 90, 3: 60 });
    expect(meta.extractedPdfpcConfig).toMatchObject({
      durationMinutes: 10,
      lastMinutes: 2,
      qrUrl: 'https://github.com/tokotoko9981/typst-presenter',
      qrLabel: 'Slides & Repository',
    });
  }, 30_000);

  it('compiles standalone typst/package/lib.typ directly without shim', async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'tp-pkg-lib-'));
    const typPath = path.join(tmpDir, 'direct.typ');
    const pdfPath = path.join(tmpDir, 'direct.pdf');

    try {
      copyFileSync(path.join(projectRoot, 'typst', 'package', 'lib.typ'), path.join(tmpDir, 'lib.typ'));
      writeFileSync(
        typPath,
        [
          '#import "lib.typ": enable-presenter-notes, presenter-config, speaker-note',
          '#show: enable-presenter-notes',
          '#presenter-config(duration: 8, last-minutes: 1)',
          '= Standalone Package Slide',
          '#speaker-note(target: 45)[Direct package lib.typ note]',
        ].join('\n'),
        'utf8',
      );
      execFileSync('typst', ['compile', '--diagnostic-format', 'short', typPath, pdfPath], {
        stdio: 'pipe',
      });

      const pdfBytes = readFileSync(pdfPath);
      const ab = pdfBytes.buffer.slice(
        pdfBytes.byteOffset,
        pdfBytes.byteOffset + pdfBytes.byteLength,
      );
      const engine = new PdfEngine({
        pdfjs: pdfjsLegacy as unknown as PdfJsLike,
        disableWorker: true,
      });
      const meta = await engine.loadDeck(ab, 'direct.pdf');
      await engine.destroy();

      expect(meta.numPages).toBe(1);
      expect(meta.extractedNotes[1]).toBe('Direct package lib.typ note');
      expect(meta.extractedSlideTargets).toEqual({ 1: 45 });
      expect(meta.extractedPdfpcConfig).toMatchObject({
        durationMinutes: 8,
        lastMinutes: 1,
      });
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe.runIf(hasTypstCli() && shouldRunPreviewPackageTests())(
  'Typst @preview starter templates integration (Polylux & Touying)',
  () => {
    it('compiles examples/starters/polylux-starter.typ and extracts embedded notes and config', async () => {
      const meta = await compileAndLoadStarter('polylux-starter.typ');

      expect(meta.numPages).toBeGreaterThanOrEqual(5);
      expect(Object.keys(meta.extractedNotes).length).toBeGreaterThanOrEqual(3);
      expect(Object.values(meta.extractedSlideTargets ?? {})).toEqual(
        expect.arrayContaining([30, 90, 60]),
      );
      expect(meta.extractedPdfpcConfig).toMatchObject({
        durationMinutes: 10,
        lastMinutes: 2,
      });
    }, 60_000);

    it('compiles examples/starters/touying-starter.typ and extracts embedded notes and config', async () => {
      const meta = await compileAndLoadStarter('touying-starter.typ');

      expect(meta.numPages).toBeGreaterThanOrEqual(4);
      expect(Object.keys(meta.extractedNotes).length).toBeGreaterThanOrEqual(3);
      expect(Object.values(meta.extractedSlideTargets ?? {})).toEqual(
        expect.arrayContaining([30, 90, 60]),
      );
      expect(meta.extractedPdfpcConfig).toMatchObject({
        durationMinutes: 10,
        lastMinutes: 2,
      });
    }, 60_000);
  },
);
