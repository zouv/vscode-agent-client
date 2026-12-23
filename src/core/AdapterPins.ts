import { githubSpecInfo } from './AgentInstall';

/**
 * Adapter builds pinned by this extension. Update these (version + commit) whenever
 * the fork is synced to a new upstream release; the next connection replaces a
 * stale cached runtime before starting, with no network lookup.
 */
export interface AdapterPin {
  /** GitHub owner/repo of the fork. */
  repo: string;
  /** Package version the pinned commit contains. */
  version: string;
  /** Full commit SHA on the fork's main branch. */
  commit: string;
}

export const ADAPTER_PINS: readonly AdapterPin[] = [
  { repo: 'zouv/claude-agent-acp', version: '0.119.2', commit: '762b8760e8b93733c8a0c84d8f8b4184cd6642c7' },
  { repo: 'zouv/codex-acp', version: '2.17.0', commit: '6a9563a2c376c54e52587093b328e533419ec944' },
];

/**
 * The pinned adapter for a configured npx spec. Only the default branch refs
 * (`main` / omitted) are mapped; an explicitly pinned commit or another fork/ref is
 * left under the user's control.
 */
export function adapterPinForSpec(spec: string): AdapterPin | undefined {
  const info = githubSpecInfo(spec);
  if (!info || info.pinned) { return undefined; }
  if (info.ref !== 'HEAD' && info.ref !== 'main') { return undefined; }
  const repo = `${info.owner}/${info.repo}`.toLowerCase();
  return ADAPTER_PINS.find(pin => pin.repo.toLowerCase() === repo);
}

/** The immutable git spec used to install/compare this adapter when a pin applies. */
export function pinnedInstallSpec(spec: string): string {
  const pin = adapterPinForSpec(spec);
  return pin ? `github:${pin.repo}#${pin.commit}` : spec;
}
