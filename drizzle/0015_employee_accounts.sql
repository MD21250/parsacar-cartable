-- Release 16.5.5: additive employee identities only.
-- Password rows are created interactively by ACTIVATE-EMPLOYEE-ACCOUNTS.cmd.
-- No existing account or operational record is overwritten or deleted here.
INSERT OR IGNORE INTO people (id,full_name,role,access_level,email) VALUES
('amir','امیر ذوالفقاری','کارمند مجموعه','self',NULL),
('dariush','داریوش سعادتی','کارمند مجموعه','self',NULL);
