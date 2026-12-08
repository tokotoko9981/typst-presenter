import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(__dirname, '../..');

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

describe('PR-5 bundle, precache, and Rust release profile optimizations ([H-13])', () => {
  it('does not import unused pdfjs-dist/web/pdf_viewer.css in src/index.css', () => {
    const indexCss = readRepoFile('src/index.css');
    expect(indexCss).not.toContain('pdfjs-dist/web/pdf_viewer.css');
  });

  it('includes wasm, pfb, ttf, and icc in workbox.globPatterns while keeping existing extensions', () => {
    const viteConfig = readRepoFile('vite.config.ts');
    const globMatch = viteConfig.match(/globPatterns:\s*\[([^\]]+)\]/s);
    expect(globMatch).not.toBeNull();

    const globPatternsBlock = globMatch?.[1] ?? '';
    const extMatch = globPatternsBlock.match(/\{([^}]+)\}/);
    expect(extMatch).not.toBeNull();

    const extensions = (extMatch?.[1] ?? '')
      .split(',')
      .map((ext) => ext.trim())
      .filter(Boolean);

    for (const requiredExt of [
      'js',
      'css',
      'html',
      'svg',
      'png',
      'pdf',
      'md',
      'mjs',
      'bcmap',
      'properties',
      'wasm',
      'pfb',
      'ttf',
      'icc',
    ]) {
      expect(extensions).toContain(requiredExt);
    }
  });

  it('configures [profile.release] with lto, strip, codegen-units, and opt-level in src-tauri/Cargo.toml', () => {
    const cargoToml = readRepoFile('src-tauri/Cargo.toml');
    const releaseSectionMatch = cargoToml.match(
      /\[profile\.release\]([\s\S]*?)(?:\n\[|$)/,
    );
    expect(releaseSectionMatch).not.toBeNull();

    const releaseSection = releaseSectionMatch?.[1] ?? '';
    expect(releaseSection).toMatch(/^\s*lto\s*=\s*"thin"\s*$/m);
    expect(releaseSection).toMatch(/^\s*strip\s*=\s*true\s*$/m);
    expect(releaseSection).toMatch(/^\s*codegen-units\s*=\s*1\s*$/m);
    expect(releaseSection).toMatch(/^\s*opt-level\s*=\s*("s"|3)\s*$/m);
  });
});
