-- MariaDB 10.4. Fail on duplicate tickets before updating any statuses.
ALTER TABLE queue_managementtable ADD UNIQUE INDEX IF NOT EXISTS uq_queue_request (request_id);
UPDATE queue_managementtable q JOIN document_requesttable r USING (request_id)
SET q.service_status = CASE r.status WHEN 'Released' THEN 'Completed' ELSE r.status END
WHERE r.status IN ('Released','Rejected','Cancelled')
AND q.service_status IN ('Waiting','Serving');
SELECT ROW_COUNT() AS corrected;
SELECT r.status,COUNT(*) AS missing_ticket FROM document_requesttable r
LEFT JOIN queue_managementtable q USING(request_id) WHERE q.queue_id IS NULL GROUP BY r.status;
