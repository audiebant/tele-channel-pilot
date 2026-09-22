// Shared display metadata for GroupReportStatus (list + detail pages).

import type { GroupReportStatus } from "@prisma/client";

export const STATUS_LABEL: Record<GroupReportStatus, string> = {
  IMPORTED: "已导入",
  ANALYZING: "理解中",
  DRAFT_READY: "草稿就绪",
  GENERATING_IMAGE: "生图中",
  IMAGE_READY: "图片就绪",
  SUBMITTED: "已提交待发布",
  PUBLISHED: "已发布",
  FAILED: "失败",
};

export const STATUS_STYLE: Record<GroupReportStatus, string> = {
  IMPORTED: "bg-neutral-100 text-neutral-600",
  ANALYZING: "bg-yellow-100 text-yellow-700",
  DRAFT_READY: "bg-blue-100 text-blue-700",
  GENERATING_IMAGE: "bg-yellow-100 text-yellow-700",
  IMAGE_READY: "bg-blue-100 text-blue-700",
  SUBMITTED: "bg-blue-100 text-blue-700",
  PUBLISHED: "bg-green-100 text-green-700",
  FAILED: "bg-red-100 text-red-700",
};

/** The ordered pipeline steps shown as a hint on the detail page. */
export const PIPELINE_STEPS: GroupReportStatus[] = [
  "IMPORTED",
  "DRAFT_READY",
  "IMAGE_READY",
  "SUBMITTED",
  "PUBLISHED",
];
