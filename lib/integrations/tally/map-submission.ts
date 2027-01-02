import type { DbProperty, DbPropValue, DbRow, ModusDatabaseDoc } from "@/lib/db/db.types";
import type {
  TallyQuestion,
  TallySubmission,
  TallySubmissionsPage,
} from "@/lib/integrations/tally/types";

function normalizeId(value: string): string {
  return value.trim();
}

function optionNameById(prop: DbProperty | undefined, raw: unknown): string | null {
  if (!prop?.options) return null;
  const id = typeof raw === "string" ? raw : typeof raw === "number" ? String(raw) : null;
  if (!id) return null;
  const match = prop.options.find((o) => o.id === id || o.name === id);
  return match?.name ?? null;
}

function toPropValue(prop: DbProperty | undefined, answer: unknown): DbPropValue {
  if (answer == null) return null;
  if (!prop) {
    if (typeof answer === "string" || typeof answer === "number" || typeof answer === "boolean")
      return answer as DbPropValue;
    return JSON.stringify(answer);
  }

  switch (prop.type) {
    case "checkbox":
      if (typeof answer === "boolean") return answer;
      if (Array.isArray(answer)) return answer.length > 0;
      return Boolean(answer);
    case "number": {
      const n =
        typeof answer === "number" ? answer : typeof answer === "string" ? Number(answer) : NaN;
      return Number.isFinite(n) ? n : null;
    }
    case "multi_select": {
      if (Array.isArray(answer)) {
        const names = answer
          .map((v) => optionNameById(prop, v) ?? (typeof v === "string" ? v : null))
          .filter((v): v is string => Boolean(v && v.trim()));
        return names.length > 0 ? names : null;
      }
      const one = optionNameById(prop, answer) ?? (typeof answer === "string" ? answer : null);
      return one ? [one] : null;
    }
    case "select":
    case "status": {
      if (Array.isArray(answer)) {
        const first = answer[0];
        return optionNameById(prop, first) ?? (typeof first === "string" ? first : null);
      }
      return optionNameById(prop, answer) ?? (typeof answer === "string" ? answer : null);
    }
    case "date":
      if (typeof answer === "string") return answer;
      return null;
    default:
      if (Array.isArray(answer)) {
        return answer
          .map((v) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : null))
          .filter((v): v is string => Boolean(v))
          .join(", ");
      }
      if (typeof answer === "object") return JSON.stringify(answer);
      if (typeof answer === "string") return answer;
      if (typeof answer === "number" || typeof answer === "boolean") return String(answer);
      return "";
  }
}

function buildQuestionLookup(questions: TallyQuestion[] | undefined): Map<string, TallyQuestion> {
  const map = new Map<string, TallyQuestion>();
  for (const q of questions ?? []) {
    if (q?.id) map.set(q.id, q);
    for (const field of q?.fields ?? []) {
      // Some responses reference field UUIDs; map them back to the owning question.
      if (field?.uuid && q?.id) map.set(field.uuid, q);
      if (field?.blockGroupUuid && q?.id) map.set(field.blockGroupUuid, q);
    }
  }
  return map;
}

export interface TallySubmissionImportResult {
  rows: DbRow[];
  importedSubmissionIds: string[];
  lastSubmissionId?: string;
}

/**
 * Convert Tally submissions into DbRows. Dedupe by existing row.tallySource.submissionId.
 * questionMap is propId -> Tally input block group UUID (from form publish).
 */
export function mapTallySubmissionsToRows(args: {
  doc: ModusDatabaseDoc;
  page: TallySubmissionsPage;
  formId: string;
  questionMap?: Record<string, string>;
}): TallySubmissionImportResult {
  const { doc, page, formId } = args;
  const questionMap = args.questionMap ?? {};
  const propById = new Map(doc.props.map((p) => [p.id, p]));
  const titleProp = doc.props.find((p) => p.type === "title");
  const questionByKey = buildQuestionLookup(page.questions);

  // Reverse map: question key -> propId
  const propIdByQuestionKey = new Map<string, string>();
  for (const [propId, questionKey] of Object.entries(questionMap)) {
    if (questionKey) propIdByQuestionKey.set(normalizeId(questionKey), propId);
  }

  // Fallback by question title matching prop name.
  for (const q of page.questions ?? []) {
    const qTitle = (q.title ?? "").trim().toLowerCase();
    if (!qTitle) continue;
    const prop = doc.props.find((p) => p.name.trim().toLowerCase() === qTitle);
    if (prop && !Array.from(propIdByQuestionKey.values()).includes(prop.id)) {
      propIdByQuestionKey.set(q.id, prop.id);
      for (const f of q.fields ?? []) propIdByQuestionKey.set(f.uuid, prop.id);
    }
  }

  const existingIds = new Set(
    doc.rows
      .map((r) => r.tallySource?.submissionId)
      .filter((v): v is string => typeof v === "string" && v.length > 0),
  );

  const rows: DbRow[] = [];
  const importedSubmissionIds: string[] = [];
  let lastSubmissionId: string | undefined;

  for (const sub of page.submissions ?? []) {
    const submissionId = String((sub as TallySubmission).id ?? "");
    if (!submissionId) continue;
    lastSubmissionId = submissionId;
    if (existingIds.has(submissionId)) continue;

    const rowProps: Record<string, DbPropValue> = {};
    let titleValue = "";

    for (const resp of sub.responses ?? []) {
      const qKey = String(resp.questionId ?? "");
      if (!qKey) continue;
      const question = questionByKey.get(qKey);
      const mappedPropId =
        propIdByQuestionKey.get(qKey) ??
        (question?.id ? propIdByQuestionKey.get(question.id) : undefined) ??
        (resp.questionId ? propIdByQuestionKey.get(String(resp.questionId)) : undefined);

      if (!mappedPropId) continue;
      const prop = propById.get(mappedPropId);
      if (!prop) continue;

      const value = toPropValue(prop, resp.answer);
      if (prop.type === "title") {
        titleValue =
          typeof value === "string"
            ? value
            : typeof value === "number" || typeof value === "boolean"
              ? String(value)
              : "";
      } else {
        rowProps[mappedPropId] = value;
      }
    }

    // Fallback title from first text answer
    if (!titleValue && titleProp) {
      for (const resp of sub.responses ?? []) {
        if (typeof resp.answer === "string" && resp.answer.trim()) {
          titleValue = resp.answer.trim().slice(0, 120);
          break;
        }
      }
    }

    const now = new Date().toISOString();
    const submittedAt = typeof sub.submittedAt === "string" ? sub.submittedAt : now;
    rows.push({
      id: `row_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      title: titleValue || "Tally response",
      props: rowProps,
      body: "",
      createdAt: submittedAt,
      updatedAt: now,
      tallySource: {
        formId,
        submissionId,
        submittedAt,
        ...(sub.responses?.[0]?.respondentId
          ? { respondentId: sub.responses[0].respondentId }
          : {}),
      },
    });
    importedSubmissionIds.push(submissionId);
  }

  return { rows, importedSubmissionIds, lastSubmissionId };
}
