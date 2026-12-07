import { apiClient, ApiClient } from './apiClient';
import type {
  ApiCreateResumeRequest,
  ApiExtractedDocument,
  ApiResumeData,
  ApiResumeSummary,
  ApiResumeWithGraph,
} from '../types/api';

export function createResumeApi(client: ApiClient = apiClient) {
  return {
    listResumes(options?: { signal?: AbortSignal }): Promise<ApiResumeSummary[]> {
      return client.get<ApiResumeSummary[]>('/api/resumes', { signal: options?.signal });
    },

    getResume(resumeId: string, options?: { signal?: AbortSignal }): Promise<ApiResumeWithGraph> {
      return client.get<ApiResumeWithGraph>(`/api/resumes/${encodeURIComponent(resumeId)}`, {
        signal: options?.signal,
      });
    },

    createResume(request: ApiCreateResumeRequest): Promise<ApiResumeWithGraph> {
      return client.post<ApiResumeWithGraph>('/api/resumes', request);
    },

    ingestResumeFile(file: File): Promise<ApiResumeWithGraph> {
      const formData = new FormData();
      formData.append('resume', file);
      return client.post<ApiResumeWithGraph>('/api/resumes/ingest', formData);
    },

    extractResumeFile(file: File): Promise<ApiExtractedDocument> {
      const formData = new FormData();
      formData.append('resume', file);
      return client.post<ApiExtractedDocument>('/api/resumes/upload', formData);
    },

    structureResumeText(text: string): Promise<ApiResumeData> {
      return client.post<ApiResumeData>('/api/resumes/structure', { text });
    },

    deleteResume(resumeId: string): Promise<void> {
      return client.del<void>(`/api/resumes/${encodeURIComponent(resumeId)}`);
    },
  };
}

export const resumeApi = createResumeApi();
