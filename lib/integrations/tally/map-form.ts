import type {
  DbFormConfig,
  DbFormField,
  DbProperty,
  DbView,
  ModusDatabaseDoc,
} from "@/lib/db/db.types";
import type { TallyBlock } from "@/lib/integrations/tally/types";

function uuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
    return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function textBlock(title: string, description?: string, submitLabel?: string): TallyBlock[] {
  const blocks: TallyBlock[] = [];
  const groupUuid = uuid();
  const trimmedSubmit = submitLabel?.trim();
  blocks.push({
    uuid: uuid(),
    type: "FORM_TITLE",
    groupUuid,
    groupType: "TEXT",
    payload: {
      title,
      html: title,
      ...(trimmedSubmit ? { button: { label: trimmedSubmit } } : {}),
    },
  });
  if (description?.trim()) {
    blocks.push(makeInputBlock("TEXT", uuid(), "TEXT", { html: description.trim() }));
  }
  return blocks;
}

function makeTitleQuestion(label: string): { groupUuid: string; blocks: TallyBlock[] } {
  const groupUuid = uuid();
  return {
    groupUuid,
    blocks: [
      {
        uuid: uuid(),
        type: "TITLE",
        groupUuid,
        groupType: "QUESTION",
        payload: { html: label },
      },
    ],
  };
}

function makeInputBlock(
  type: string,
  groupUuid: string,
  groupType: string,
  payload: Record<string, unknown>,
): TallyBlock {
  return { uuid: uuid(), type, groupUuid, groupType, payload };
}

function optionsForProperty(prop: DbProperty | undefined): string[] {
  if (!prop?.options) return [];
  return prop.options.map((o) => o.name).filter(Boolean);
}

function choiceBlocks(
  kind: "MULTIPLE_CHOICE_OPTION" | "DROPDOWN_OPTION" | "CHECKBOX" | "MULTI_SELECT_OPTION",
  options: string[],
  required: boolean,
): TallyBlock[] {
  const groupUuid = uuid();
  const groupType =
    kind === "MULTIPLE_CHOICE_OPTION"
      ? "MULTIPLE_CHOICE"
      : kind === "DROPDOWN_OPTION"
        ? "DROPDOWN"
        : kind === "CHECKBOX"
          ? "CHECKBOXES"
          : "MULTI_SELECT";
  const safe = options.length > 0 ? options : ["Option 1"];
  return safe.map((name, index) =>
    makeInputBlock(kind, groupUuid, groupType, {
      isRequired: required && index === 0,
      isFirst: index === 0,
      isLast: index === safe.length - 1,
      index,
      text: name,
    }),
  );
}

function mapFieldToBlocks(
  field: DbFormField,
  prop: DbProperty | undefined,
): { blocks: TallyBlock[]; questionKey?: string } {
  const label = (field.label?.trim() || prop?.name || "Question").trim();
  const required = Boolean(field.required);
  const placeholder = field.placeholder?.trim() || undefined;
  const description = field.description?.trim();
  const title = makeTitleQuestion(label);
  const blocks: TallyBlock[] = [...title.blocks];
  if (description) {
    blocks.push(makeInputBlock("TEXT", uuid(), "TEXT", { html: description }));
  }

  const type = prop?.type ?? "text";
  const inputGroup = uuid();
  const questionContentStart = blocks.length;

  switch (type) {
    case "number":
      blocks.push(
        makeInputBlock("INPUT_NUMBER", inputGroup, "INPUT_NUMBER", {
          isRequired: required,
          placeholder,
          ...(typeof field.min === "number" ? { minNumber: field.min, hasMinNumber: true } : {}),
          ...(typeof field.max === "number" ? { maxNumber: field.max, hasMaxNumber: true } : {}),
        }),
      );
      break;
    case "email":
      blocks.push(
        makeInputBlock("INPUT_EMAIL", inputGroup, "INPUT_EMAIL", {
          isRequired: required,
          placeholder,
        }),
      );
      break;
    case "url":
      blocks.push(
        makeInputBlock("INPUT_LINK", inputGroup, "INPUT_LINK", {
          isRequired: required,
          placeholder,
        }),
      );
      break;
    case "phone":
      blocks.push(
        makeInputBlock("INPUT_PHONE_NUMBER", inputGroup, "INPUT_PHONE_NUMBER", {
          isRequired: required,
          placeholder,
        }),
      );
      break;
    case "date":
      blocks.push(makeInputBlock("INPUT_DATE", inputGroup, "INPUT_DATE", { isRequired: required }));
      break;
    case "checkbox":
      blocks.push(
        ...choiceBlocks("CHECKBOX", [label], required).map((b) => ({
          ...b,
          payload: { ...b.payload, text: label },
        })),
      );
      break;
    case "select":
    case "status": {
      const opts = optionsForProperty(prop);
      blocks.push(...choiceBlocks("DROPDOWN_OPTION", opts, required));
      break;
    }
    case "multi_select": {
      const opts = optionsForProperty(prop);
      blocks.push(...choiceBlocks("MULTI_SELECT_OPTION", opts, required));
      break;
    }
    case "text":
    case "title":
    default:
      if (field.multiline || (type === "text" && (field.maxLength ?? 0) > 120)) {
        blocks.push(
          makeInputBlock("TEXTAREA", inputGroup, "TEXTAREA", {
            isRequired: required,
            placeholder,
            ...(typeof field.maxLength === "number"
              ? { hasMaxCharacters: true, maxCharacters: field.maxLength }
              : {}),
            ...(typeof field.minLength === "number"
              ? { hasMinCharacters: true, minCharacters: field.minLength }
              : {}),
          }),
        );
      } else {
        blocks.push(
          makeInputBlock("INPUT_TEXT", inputGroup, "INPUT_TEXT", {
            isRequired: required,
            placeholder,
            ...(typeof field.maxLength === "number"
              ? { hasMaxCharacters: true, maxCharacters: field.maxLength }
              : {}),
            ...(typeof field.minLength === "number"
              ? { hasMinCharacters: true, minCharacters: field.minLength }
              : {}),
          }),
        );
      }
      break;
  }

  // Tally question responses reference the block group UUID, not the TITLE block UUID.
  return { blocks, questionKey: blocks[questionContentStart]?.groupUuid };
}

export interface TallyFormBuildResult {
  blocks: TallyBlock[];
  questionMap: Record<string, string>; // propId -> input block group UUID
}

export function buildTallyFormFromDatabase(
  doc: ModusDatabaseDoc,
  view: DbView,
): TallyFormBuildResult {
  const formConfig: DbFormConfig = view.form ?? {};
  const title = (formConfig.title?.trim() || doc.title || "Untitled form").trim();
  const description = formConfig.description?.trim();
  const blocks: TallyBlock[] = [...textBlock(title, description, formConfig.submitLabel)];

  const propsById = new Map(doc.props.map((p) => [p.id, p]));
  const candidateProps = doc.props.filter(
    (p) =>
      p.type === "title" ||
      ![
        "created_time",
        "last_edited_time",
        "created_by",
        "last_edited_by",
        "formula",
        "rollup",
        "unique_id",
        "button",
      ].includes(p.type),
  );
  const configured: DbFormField[] = formConfig.fields?.length
    ? formConfig.fields.filter((f) => candidateProps.some((p) => p.id === f.prop))
    : candidateProps.map((p) => ({ prop: p.id, required: p.type === "title" }));

  const questionMap: Record<string, string> = {};
  for (const field of configured) {
    if (field.hidden) continue;
    const prop = propsById.get(field.prop);
    const mapped = mapFieldToBlocks(field, prop);
    blocks.push(...mapped.blocks);
    if (mapped.questionKey) questionMap[field.prop] = mapped.questionKey;
  }

  if (formConfig.includeNotes) {
    const notes = makeTitleQuestion(formConfig.notesLabel?.trim() || "Notes");
    blocks.push(...notes.blocks);
    blocks.push(
      makeInputBlock("TEXTAREA", uuid(), "TEXTAREA", {
        isRequired: false,
        placeholder: "Add any extra details",
      }),
    );
  }

  return { blocks, questionMap };
}

export function buildTallySettingsFromForm(formConfig: DbFormConfig): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  if (typeof formConfig.acceptingResponses === "boolean")
    settings.isClosed = !formConfig.acceptingResponses;
  if (typeof formConfig.responseLimit === "number" && formConfig.responseLimit > 0)
    settings.submissionsLimit = Math.floor(formConfig.responseLimit);
  if (formConfig.redirectUrl?.trim()) {
    settings.redirectOnCompletion = { html: formConfig.redirectUrl.trim() };
  }
  return settings;
}
