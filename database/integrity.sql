-- Read-only. Report totals only. Do not invent legacy ticket or receipt details.
SELECT 'active_missing_ticket' AS issue, COUNT(*) AS total
FROM document_requesttable r LEFT JOIN queue_managementtable q USING(request_id)
WHERE q.queue_id IS NULL AND r.status NOT IN ('Released','Cancelled','Rejected')
UNION ALL
SELECT 'duplicate_active_numbers', COUNT(*) FROM (
  SELECT r.pick_up_date, q.daily_sequence_no
  FROM document_requesttable r JOIN queue_managementtable q USING(request_id)
  WHERE r.status NOT IN ('Released','Cancelled','Rejected')
  GROUP BY r.pick_up_date,q.daily_sequence_no HAVING COUNT(*) > 1
) duplicates
UNION ALL
SELECT 'invalid_closed_status', COUNT(*)
FROM document_requesttable r JOIN queue_managementtable q USING(request_id)
WHERE r.status IN ('Released','Cancelled','Rejected')
AND NOT (q.service_status <=> IF(r.status='Released','Completed',r.status))
UNION ALL
SELECT 'receipt_mismatch', COUNT(*)
FROM payment_receipts p LEFT JOIN document_requesttable r USING(request_id)
WHERE r.request_id IS NULL OR NOT (r.or_number <=> p.or_number)
UNION ALL
SELECT 'missing_payment_record', COUNT(*)
FROM document_requesttable r LEFT JOIN payment_receipts p USING(request_id)
WHERE p.request_id IS NULL AND LENGTH(TRIM(r.or_number)) > 0 AND r.request_id NOT IN (84,85,86)
UNION ALL
SELECT 'orphaned_request', COUNT(*)
FROM document_requesttable r LEFT JOIN resident_profiletable p USING(resident_id)
LEFT JOIN document_templatetable d USING(doc_type_id)
WHERE p.resident_id IS NULL OR d.doc_type_id IS NULL
UNION ALL
SELECT 'orphaned_ticket', COUNT(*)
FROM queue_managementtable q LEFT JOIN document_requesttable r USING(request_id)
WHERE r.request_id IS NULL;
