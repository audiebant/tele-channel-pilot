// Group report pipeline — shared domain types.
// The pipeline boundary is: NormalizedGroupMessage (any MessageSource) →
// GroupReportContext → GroupReportDraft (any analysis provider) → captionDoc
// → Post. Nothing here touches prisma or the network.

export interface NormalizedGroupMessage {
  sender: string;
  sentAt: Date | null;
  text: string;
  /** Upstream message id (Telegram etc.); manual import has none. */
  externalId?: string;
  /** Persisted GroupMessage row id (pool-backed sources) — feeds sourceMessageIds. */
  dbId?: string;
  /** Original import block / upstream payload, persisted for audit. */
  raw?: unknown;
}

export interface GroupReportContext {
  sourceId: string;
  periodStart: Date | null;
  periodEnd: Date | null;
  messageCount: number;
  participantCount: number;
  /** Flat text transcript fed to the analysis provider. */
  transcript: string;
}

export interface GroupReportDraft {
  title: string;
  summary: string;
  keyPoints: string[];
  sentiment: string;
  topics: string[];
  /** One-line visual direction the model derives from the day's topics. */
  theme: string;
  /** Complete image prompt, consistent with theme. */
  imagePrompt: string;
  /** Server-computed from the run's imported messages — never model-echoed. */
  sourceMessageIds: string[];
}

// mediaJson entry shape on Post. Structural copy of payload.ts' MediaRef —
// deliberately not imported, keeping this domain free of send-pipeline coupling.
export interface MediaItem {
  key: string;
  type: "image";
}

// Result convention shared across the pipeline (cf. BuildResult in payload.ts).
export type Result<T> = { ok: true } & T | { ok: false; message: string };
