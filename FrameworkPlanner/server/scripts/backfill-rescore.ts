/**
 * Gap 2: RELAS backfill/rescore + follow-up dedupe.
 *
 * Dry-run by default — prints counts and the change list, writes nothing.
 * Writes require explicit flags, independently:
 *   npx tsx --env-file=.env server/scripts/backfill-rescore.ts                 # dry-run
 *   npx tsx --env-file=.env server/scripts/backfill-rescore.ts --apply         # rescore writes
 *   npx tsx --env-file=.env server/scripts/backfill-rescore.ts --apply-dedupe  # cancel duplicate follow-ups
 *   ... --limit 50 --json
 *
 * Rescore writes go through storage.updateLead/updateProperty so RELAS,
 * MAO and score snapshots stay on the canonical path. No outreach is
 * triggered (no stage changes, no sends). Unknown data stays no-data:
 * records with zero known RELAS factors are counted and left untouched.
 */
import { pool } from "../db.js";
import { storage } from "../storage.js";
import { parseBackfillArgs, runBackfill } from "../services/queue/backfill.js";

async function main() {
  const args = parseBackfillArgs(process.argv.slice(2));
  const limitSql = args.limit ? ` LIMIT ${args.limit}` : "";
  console.log(
    `== RELAS backfill — rescore: ${args.apply ? "APPLY" : "DRY-RUN"}, ` +
    `dedupe: ${args.applyDedupe ? "APPLY (cancel duplicates)" : "DRY-RUN"}` +
    `${args.limit ? `, limit ${args.limit}/entity` : ""} ==\n`,
  );

  const leadRows = (await pool.query(
    `SELECT id, address, city, state, owner_name AS "ownerName", owner_phone AS "ownerPhone",
            owner_email AS "ownerEmail", owner_occupied AS "ownerOccupied",
            owner_mailing_address AS "ownerMailingAddress", owner_mailing_state AS "ownerMailingState",
            last_sale_date AS "lastSaleDate", owner_type AS "ownerType", tags, status,
            relas_score AS "relasScore", relas_confidence AS "relasConfidence", relas_reasons AS "relasReasons"
       FROM leads WHERE archived_at IS NULL ORDER BY id${limitSql}`,
  )).rows;
  const oppRows = (await pool.query(
    `SELECT id, address, city, state, status, stage, occupancy, owner_name AS "ownerName",
            owner_mailing_address AS "ownerMailingAddress", owner_mailing_state AS "ownerMailingState",
            last_sale_date AS "lastSaleDate", owner_type AS "ownerType",
            source_lead_id AS "sourceLeadId",
            relas_score AS "relasScore", relas_confidence AS "relasConfidence", relas_reasons AS "relasReasons"
       FROM properties ORDER BY id${limitSql}`,
  )).rows;
  const taskRows = (await pool.query(
    `SELECT id, title, type, status, due_at AS "dueAt", completed_at AS "completedAt",
            related_entity_type AS "relatedEntityType", related_entity_id AS "relatedEntityId",
            created_at AS "createdAt"
       FROM tasks ORDER BY id`,
  )).rows;

  // Match storage.updateProperty's merge (source lead under opportunity)
  // so the dry-run plan predicts the apply result.
  const leadById = new Map(leadRows.map((l: any) => [l.id, l]));
  const opportunities = oppRows.map((o: any) => ({
    ...(o.sourceLeadId ? leadById.get(o.sourceLeadId) || {} : {}),
    ...o,
  }));

  const report = await runBackfill(
    { leads: leadRows, opportunities, tasks: taskRows },
    {
      rescoreLead: (id) => storage.updateLead(id, {} as any),
      rescoreOpportunity: (id) => storage.updateProperty(id, {} as any),
      cancelTask: (id) => storage.updateTask(id, { status: "canceled" } as any),
    },
    { apply: args.apply, applyDedupe: args.applyDedupe },
  );

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const [label, plan] of [["Leads", report.leads], ["Opportunities", report.opportunities]] as const) {
      console.log(
        `${label}: ${plan.total} scanned, ${plan.wouldChange} would change, ` +
        `${plan.unchanged} unchanged, ${plan.noData} no-data (left untouched), ${plan.excluded} excluded (municipal)`,
      );
      for (const c of plan.changes.slice(0, 20)) {
        console.log(`  #${c.id}: ${c.fromScore ?? "no-data"} -> ${c.toScore ?? "excluded"} (confidence ${c.confidence ?? "no-data"})`);
      }
      if (plan.changes.length > 20) console.log(`  …and ${plan.changes.length - 20} more (use --json for the full list)`);
    }
    console.log(
      `Follow-up dedupe: ${report.followUpDedupe.groups.length} duplicate group(s), ` +
      `${report.followUpDedupe.duplicateCount} duplicate task(s) ${args.applyDedupe ? "canceled" : "would be canceled"}`,
    );
    console.log(
      args.apply || args.applyDedupe
        ? `\nApplied: ${report.applied.leadsRescored} lead(s), ${report.applied.opportunitiesRescored} opportunity(ies) rescored, ` +
          `${report.applied.duplicateFollowUpsCanceled} duplicate follow-up(s) canceled.`
        : "\nDry-run only — nothing was written. Re-run with --apply and/or --apply-dedupe to write.",
    );
  }
  await pool.end();
}

main().catch(async (e) => {
  console.error(e?.message || e);
  await pool.end().catch(() => {});
  process.exit(1);
});
