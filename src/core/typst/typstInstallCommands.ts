export type TypstHostOs = 'windows' | 'macos' | 'linux';

export interface TypstInstallCommandOption {
  id: string;
  os: TypstHostOs;
  label: string;
  command: string;
}

export interface TypstInstallCommandPlan {
  os: TypstHostOs;
  primary: TypstInstallCommandOption;
  alternatives: TypstInstallCommandOption[];
}

const INSTALL_OPTIONS: Record<string, TypstInstallCommandOption> = {
  winget: {
    id: 'winget',
    os: 'windows',
    label: 'Windows (WinGet)',
    command: 'winget install Typst.Typst',
  },
  scoop: {
    id: 'scoop',
    os: 'windows',
    label: 'Windows (Scoop)',
    command: 'scoop install typst',
  },
  homebrew: {
    id: 'homebrew',
    os: 'macos',
    label: 'macOS / Linux (Homebrew)',
    command: 'brew install typst',
  },
  cargo: {
    id: 'cargo',
    os: 'linux',
    label: 'Cargo (Rust)',
    command: 'cargo install --locked typst-cli',
  },
};

export function detectHostOs(
  platformOs?: string | null,
  userAgent?: string | null,
): TypstHostOs {
  const normalizedPlatform = (platformOs ?? '').trim().toLowerCase();
  if (normalizedPlatform === 'windows' || normalizedPlatform.startsWith('win')) {
    return 'windows';
  }
  if (
    normalizedPlatform === 'macos' ||
    normalizedPlatform === 'darwin' ||
    normalizedPlatform.includes('mac')
  ) {
    return 'macos';
  }
  if (
    normalizedPlatform === 'linux' ||
    normalizedPlatform === 'freebsd' ||
    normalizedPlatform === 'openbsd' ||
    normalizedPlatform === 'netbsd'
  ) {
    return 'linux';
  }

  const ua = (userAgent ?? '').toLowerCase();
  if (ua.includes('windows') || ua.includes('win32') || ua.includes('win64')) {
    return 'windows';
  }
  if (ua.includes('mac os') || ua.includes('macintosh') || ua.includes('darwin')) {
    return 'macos';
  }
  return 'linux';
}

export function getTypstInstallCommands(os: TypstHostOs): TypstInstallCommandPlan {
  if (os === 'windows') {
    return {
      os,
      primary: INSTALL_OPTIONS.winget,
      alternatives: [INSTALL_OPTIONS.scoop, INSTALL_OPTIONS.cargo, INSTALL_OPTIONS.homebrew],
    };
  }
  if (os === 'macos') {
    return {
      os,
      primary: INSTALL_OPTIONS.homebrew,
      alternatives: [INSTALL_OPTIONS.cargo, INSTALL_OPTIONS.winget],
    };
  }
  return {
    os,
    primary: INSTALL_OPTIONS.cargo,
    alternatives: [INSTALL_OPTIONS.homebrew, INSTALL_OPTIONS.winget],
  };
}
