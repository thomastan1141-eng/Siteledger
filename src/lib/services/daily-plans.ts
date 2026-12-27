import {

  collection,

  doc,

  getDocs,

  orderBy,

  query,

  setDoc,

  where,

} from "firebase/firestore";

import { getFirebaseDb } from "../firebase";

import { AUTH_BYPASS } from "../demo";

import { COMPANY_ID, DEFAULT_WORK_ITEM_COLOR } from "../constants";

import { dailyPlansPath, requireTenantId } from "../paths";

import { sanitizeForFirestore } from "../sanitize";

import {
  htmlToLegacyItems,
  sanitizeCalendarHtml,
} from "../calendar-rich-text";
import type {
  DailyPlan,
  DailyPlanCellFormat,
  DailyPlanWorkItem,
} from "../types";
import { eachDateKeyInclusive } from "../utils";



let demoPlans: DailyPlan[] = [

  {

    id: "plan-bw-2026-08-03",

    projectId: "demo-berwick",

    companyId: COMPANY_ID,

    date: "2026-08-03",

    items: [

      { workText: "Electrical work", color: "#c96f45" },

      { workText: "Site inspection", color: "#52705d" },

    ],

    clientVisible: true,

    note: "Coordinator on site after lunch.",

    createdAt: "2026-08-02T10:00:00.000Z",

    updatedAt: "2026-08-02T10:00:00.000Z",

  },

  {

    id: "plan-bw-2026-08-05",

    projectId: "demo-berwick",

    companyId: COMPANY_ID,

    date: "2026-08-05",

    items: [{ workText: "Tiling work", color: "#4a5d73" }],

    clientVisible: true,

    reminder: "Tile delivery check",

    createdAt: "2026-08-02T10:00:00.000Z",

    updatedAt: "2026-08-02T10:00:00.000Z",

  },

];



/** Missing clientVisible behaves as true (same model as Schedule). */

export function isDailyPlanClientVisible(

  plan: Pick<DailyPlan, "clientVisible"> | null | undefined,

) {

  return plan?.clientVisible !== false;

}



export async function listDailyPlans(

  projectId: string,

  options?: {

    year?: number;

    month?: number;

    workspaceId?: string;

    clientOnly?: boolean;

  },

) {

  const ws = requireTenantId(options?.workspaceId);

  let plans: DailyPlan[];



  if (AUTH_BYPASS) {

    plans = demoPlans.filter((p) => p.projectId === projectId);

    if (options?.clientOnly) {

      plans = plans.filter(isDailyPlanClientVisible);

    }

  } else {

    const plansRef = collection(

      getFirebaseDb(),

      dailyPlansPath(projectId, ws),

    );

    // Client queries must constrain to clientVisible == true so Rules can

    // evaluate the list. Saves always stamp the field (default true); legacy

    // docs without the field remain readable by getDoc Rules but may not

    // appear in this query until re-saved.

    const snap = await getDocs(

      options?.clientOnly

        ? query(plansRef, where("clientVisible", "==", true))

        : plansRef,

    );

    plans = snap.docs.map(

      (d) => ({ id: d.id, ...(d.data() as Omit<DailyPlan, "id">) }) as DailyPlan,

    );

  }



  if (options?.clientOnly) {

    plans = plans.filter(isDailyPlanClientVisible);

  }



  if (options?.year && options?.month) {

    const prefix = `${options.year}-${String(options.month).padStart(2, "0")}`;

    plans = plans.filter((p) => p.date.startsWith(prefix));

  }



  return plans.sort((a, b) => a.date.localeCompare(b.date));

}

/** Inclusive yyyy-MM-dd range — scoped to one project; staff or clientVisible query. */
export async function listDailyPlansInDateRange(
  projectId: string,
  options: {
    startDate: string;
    endDate: string;
    workspaceId?: string;
    clientOnly?: boolean;
  },
) {
  const start = (options.startDate || "").trim();
  const end = (options.endDate || "").trim();
  if (!start || !end || !/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    return [] as DailyPlan[];
  }
  const endBound = /^\d{4}-\d{2}-\d{2}$/.test(end) ? end : start;
  const from = start <= endBound ? start : endBound;
  const to = start <= endBound ? endBound : start;

  const ws = requireTenantId(options.workspaceId);
  let plans: DailyPlan[];

  if (AUTH_BYPASS) {
    plans = demoPlans.filter(
      (p) =>
        p.projectId === projectId &&
        p.date >= from &&
        p.date <= to,
    );
    if (options.clientOnly) {
      plans = plans.filter(isDailyPlanClientVisible);
    }
  } else {
    const plansRef = collection(
      getFirebaseDb(),
      dailyPlansPath(projectId, ws),
    );
    const snap = await getDocs(
      options.clientOnly
        ? query(
            plansRef,
            where("clientVisible", "==", true),
            where("date", ">=", from),
            where("date", "<=", to),
            orderBy("date", "asc"),
          )
        : query(
            plansRef,
            where("date", ">=", from),
            where("date", "<=", to),
            orderBy("date", "asc"),
          ),
    );
    plans = snap.docs.map(
      (d) => ({ id: d.id, ...(d.data() as Omit<DailyPlan, "id">) }) as DailyPlan,
    );
    if (options.clientOnly) {
      plans = plans.filter(isDailyPlanClientVisible);
    }
  }

  return plans.sort((a, b) => a.date.localeCompare(b.date));
}



export async function getDailyPlan(

  projectId: string,

  date: string,

  workspaceId?: string,

) {

  const plans = await listDailyPlans(projectId, { workspaceId });

  return plans.find((p) => p.date === date) || null;

}



export async function saveDailyPlan(input: {

  projectId: string;

  date: string;

  items?: DailyPlanWorkItem[];

  contentHtml?: string | null;

  cellFormat?: DailyPlanCellFormat | null;

  reminder?: string;

  note?: string | null;

  /** Defaults to true when omitted (Share with client). */

  clientVisible?: boolean;

  workspaceId?: string;

}) {

  const ws = requireTenantId(input.workspaceId);

  const sanitized = input.contentHtml
    ? sanitizeCalendarHtml(input.contentHtml)
    : "";
  const normalizedHtml = sanitized.trim() || null;

  const itemsSource =
    input.items !== undefined
      ? input.items
      : normalizedHtml === null
        ? []
        : htmlToLegacyItems(normalizedHtml);

  const items = itemsSource

    .map((item) => ({

      workText: item.workText.trim(),

      color: item.color || DEFAULT_WORK_ITEM_COLOR,

    }))

    .filter((item) => item.workText);



  const now = new Date().toISOString();

  const id = input.date;

  const existing = await getDailyPlan(input.projectId, input.date, ws);

  const resolvedNote =
    input.note !== undefined
      ? input.note?.trim() || null
      : normalizedHtml === null
        ? null
        : existing?.note?.trim() || null;

  const plan = sanitizeForFirestore({

    id,

    projectId: input.projectId,

    companyId: ws,

    date: input.date,

    items,

    contentHtml: normalizedHtml,

    cellFormat: input.cellFormat || existing?.cellFormat || null,

    clientVisible: input.clientVisible !== false,

    reminder: input.reminder?.trim() ?? existing?.reminder ?? null,

    note: resolvedNote,

    createdAt: existing?.createdAt || now,

    updatedAt: now,

  }) as DailyPlan;



  if (AUTH_BYPASS) {

    demoPlans = [

      plan,

      ...demoPlans.filter(

        (p) => !(p.projectId === input.projectId && p.date === input.date),

      ),

    ];

    return plan;

  }



  const { id: _id, ...payload } = plan;

  await setDoc(

    doc(getFirebaseDb(), dailyPlansPath(input.projectId, ws), id),

    payload,

    { merge: true },

  );

  return plan;

}



export async function listClientVisiblePlans(

  projectId: string,

  workspaceId?: string,

) {

  const plans = await listDailyPlans(projectId, {

    workspaceId,

    clientOnly: true,

  });

  return plans.filter(
    (plan) =>
      plan.items.length > 0 ||
      plan.note ||
      (plan.contentHtml && plan.contentHtml.trim()),
  );

}

export async function saveDailyPlansInRange(input: {
  projectId: string;
  startDate: string;
  endDate?: string;
  items: DailyPlanWorkItem[];
  reminder?: string;
  note?: string;
  clientVisible?: boolean;
  workspaceId?: string;
}) {
  const end = (input.endDate || "").trim();
  const dates = eachDateKeyInclusive(
    input.startDate,
    end || input.startDate,
  );
  const saved: DailyPlan[] = [];
  for (const date of dates) {
    saved.push(
      await saveDailyPlan({
        projectId: input.projectId,
        date,
        items: input.items,
        reminder: input.reminder,
        note: input.note,
        clientVisible: input.clientVisible,
        workspaceId: input.workspaceId,
      }),
    );
  }
  return saved;
}
