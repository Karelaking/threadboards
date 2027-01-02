export const TALLY_API_BASE = "https://api.tally.so";
export const TALLY_OAUTH_AUTHORIZE_URL = "https://api.tally.so/oauth/authorize";
export const TALLY_OAUTH_TOKEN_URL = "https://api.tally.so/oauth/token";
export const TALLY_OAUTH_REGISTER_URL = "https://api.tally.so/oauth/register";
export const TALLY_OAUTH_SCOPES = "mcp";
export const TALLY_MCP_URL = "https://api.tally.so/mcp";
export const TALLY_MCP_RESOURCE = "https://api.tally.so/mcp";
export const TALLY_API_VERSION = "2025-02-01";

export interface TallyOAuthClientRegistration {
  clientId: string;
  redirectUris: string[];
  scope?: string;
  createdAt: string;
}

export interface TallyOAuthTokens {
  accessToken: string;
  refreshToken?: string;
  tokenType?: string;
  scope?: string;
  expiresAt?: string;
}

export interface TallyStoredAuth {
  registration?: TallyOAuthClientRegistration;
  tokens?: TallyOAuthTokens;
  user?: TallyUser;
}

export interface TallyUser {
  id: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  email?: string;
  avatarUrl?: string | null;
  subscriptionPlan?: string;
}

export interface TallyWorkspace {
  id: string;
  name: string;
}

export interface TallyFormSummary {
  id: string;
  name: string;
  publicUrl?: string;
  shareUrl?: string;
  url?: string;
  workspaceId?: string;
  status?: "BLANK" | "DRAFT" | "PUBLISHED";
  numberOfSubmissions?: number;
  isClosed?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface TallyForm extends TallyFormSummary {
  blocks?: TallyBlock[];
  settings?: Record<string, unknown>;
}

export type TallyBlockType =
  | "FORM_TITLE"
  | "TITLE"
  | "TEXT"
  | "LABEL"
  | "HEADING_1"
  | "HEADING_2"
  | "HEADING_3"
  | "DIVIDER"
  | "PAGE_BREAK"
  | "IMAGE"
  | "EMBED"
  | "EMBED_VIDEO"
  | "EMBED_AUDIO"
  | "INPUT_TEXT"
  | "TEXTAREA"
  | "INPUT_NUMBER"
  | "INPUT_EMAIL"
  | "INPUT_LINK"
  | "INPUT_PHONE_NUMBER"
  | "INPUT_DATE"
  | "INPUT_TIME"
  | "MULTIPLE_CHOICE_OPTION"
  | "CHECKBOX"
  | "DROPDOWN_OPTION"
  | "RANKING_OPTION"
  | "MULTI_SELECT_OPTION"
  | "LINEAR_SCALE"
  | "RATING"
  | "MATRIX"
  | "MATRIX_ROW"
  | "MATRIX_COLUMN"
  | "FILE_UPLOAD"
  | "SIGNATURE"
  | "PAYMENT"
  | "HIDDEN_FIELDS"
  | "CONDITIONAL_LOGIC"
  | "CALCULATED_FIELDS"
  | "CAPTCHA"
  | "RESPONDENT_COUNTRY";

export interface TallyBlock {
  uuid: string;
  type: TallyBlockType | (string & {});
  groupUuid: string;
  groupType: string;
  payload: Record<string, unknown>;
}

export interface TallyQuestionField {
  uuid: string;
  type: string;
  blockGroupUuid: string;
  title?: string;
}

export interface TallyQuestion {
  id: string;
  type: string;
  title?: string;
  isTitleModifiedByUser?: boolean;
  formId?: string;
  isDeleted?: boolean;
  numberOfResponses?: number;
  createdAt?: string;
  updatedAt?: string;
  fields?: TallyQuestionField[];
}

export interface TallySubmissionAnswer {
  id?: string;
  formId?: string;
  questionId: string;
  respondentId?: string;
  submissionId?: string;
  sessionUuid?: string;
  answer: unknown;
  formattedAnswer?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface TallySubmission {
  id: string;
  formId: string;
  isCompleted?: boolean;
  submittedAt?: string;
  locale?: string | null;
  previewUrl?: string;
  pdfUrl?: string;
  responses: TallySubmissionAnswer[];
}

export interface TallySubmissionsPage {
  page?: number;
  limit?: number;
  hasMore?: boolean;
  totalNumberOfSubmissionsPerFilter?: {
    all?: number;
    completed?: number;
    partial?: number;
  };
  questions?: TallyQuestion[];
  submissions: TallySubmission[];
}

export interface TallyMcpTool {
  name: string;
  description?: string;
  inputSchema?: {
    type?: string;
    properties?: Record<string, { type?: string; description?: string; [key: string]: unknown }>;
    required?: string[];
    [key: string]: unknown;
  };
}

export interface TallyApiErrorShape {
  message?: string;
  error?: string;
  status?: number;
}
