import type {
  GraphLink,
  GraphNode,
  MitigationRecommendation,
  SBOMAnalysis,
  SimulationResult,
} from '../types';

export interface AuthenticatedUser {
  id: string;
  email: string;
}

export interface AnalysisSummary {
  id: string;
  name: string;
  format: 'cyclonedx' | 'spdx';
  enrichment_status: string;
  created_at: string;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export const UNAUTHORIZED_EVENT = 'cyberdomino:unauthorized';

const request = async <T>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, { ...init, credentials: 'include' });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    const message =
      typeof payload === 'object' &&
      payload !== null &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : `Request failed with HTTP ${response.status}.`;
    throw new ApiError(message, response.status);
  }
  return payload as T;
};

export const register = (email: string, password: string) =>
  request<{ user: AuthenticatedUser }>('/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

export const login = (email: string, password: string) =>
  request<{ user: AuthenticatedUser }>('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

export const currentUser = () =>
  request<{ user: AuthenticatedUser }>('/api/auth/me');

export const logout = () =>
  request<void>('/api/auth/logout', { method: 'POST' });

export const listSBOMs = () =>
  request<{ analyses: AnalysisSummary[] }>('/api/sbom');

export const uploadSBOM = async (
  file: File,
  format: 'cyclonedx' | 'spdx',
): Promise<SBOMAnalysis> => {
  const text = await file.text();
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }
  return request<SBOMAnalysis>('/api/sbom/upload', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ format, name: file.name, sbom: document }),
  });
};

export const fetchSBOM = (sbomId: string): Promise<SBOMAnalysis> =>
  request<SBOMAnalysis>(`/api/sbom/${encodeURIComponent(sbomId)}`);

export const fetchDependencyGraph = (
  sbomId: string,
): Promise<{ nodes: GraphNode[]; links: GraphLink[] }> =>
  request(`/api/dependencies/graph/${encodeURIComponent(sbomId)}`);

export const fetchMitigations = (
  sbomId: string,
): Promise<MitigationRecommendation[]> =>
  request(`/api/mitigation/${encodeURIComponent(sbomId)}`);

export const runSimulation = (
  sbomId: string,
  targetNodeId: string,
  scenario: 'compromised' | 'patched' = 'compromised',
): Promise<SimulationResult> =>
  request('/api/simulation/run', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sbomId, targetNodeId, scenario }),
  });
