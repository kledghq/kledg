-- Mise en demeure received for a deadline of the calendar (lib/late-obligations): the day the
-- company received the administration's formal notice to file, which changes the surcharge stage.
ALTER TABLE "declaration_statuses" ADD COLUMN "formalNoticeReceivedOn" DATE;

-- A row that only records a formal notice says something too.
ALTER TABLE "declaration_statuses" DROP CONSTRAINT "declaration_statuses_content_check";
ALTER TABLE "declaration_statuses" ADD CONSTRAINT "declaration_statuses_content_check"
  CHECK ("filedOn" IS NOT NULL OR "paidOn" IS NOT NULL OR "notDue" OR "note" IS NOT NULL OR "attachmentId" IS NOT NULL OR "attachmentReference" IS NOT NULL OR "filingMethod" IS NOT NULL OR "paymentMethod" IS NOT NULL OR "formalNoticeReceivedOn" IS NOT NULL);
