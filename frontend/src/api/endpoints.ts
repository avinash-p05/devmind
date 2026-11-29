// One function per backend endpoint, so components never build URLs themselves.
import { request } from "./client";
import type {
  ChatRequest,
  ChatResponse,
  DocumentCreate,
  DocumentList,
  EvaluationRun,
  EvaluationRunRequest,
  IncidentAnalysis,
  IncidentRequest,
  IngestionJob,
  SearchRequest,
  SearchResponse,
  Stats,
} from "./types";

export const devmindApi = {
  stats: () => request<Stats>("/stats"),
  search: (body: SearchRequest) => request<SearchResponse>("/search", body),
  chat: (body: ChatRequest) => request<ChatResponse>("/chat", body),
  analyzeIncident: (body: IncidentRequest) => request<IncidentAnalysis>("/incidents/analyze", body),
  listDocuments: (limit: number) => request<DocumentList>(`/documents?limit=${limit}`),
  enqueueDocument: (body: DocumentCreate) => request<IngestionJob>("/ingestions", body),
  ingestionJob: (id: string) => request<IngestionJob>(`/ingestions/${id}`),
  runEvaluation: (body: EvaluationRunRequest) => request<EvaluationRun>("/evaluations/run", body),
};
