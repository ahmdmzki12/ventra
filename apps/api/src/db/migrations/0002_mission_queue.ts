// Mission queue in the database: whichever app process holds a mission's lease runs it. A lease that is not
// renewed (process restarted or killed for being idle) expires, and another process picks the mission up again.
export default `
ALTER TABLE missions
  ADD COLUMN run_attempts int NOT NULL DEFAULT 0,
  ADD COLUMN lease_owner varchar(32) NULL,
  ADD COLUMN lease_until datetime(3) NULL,
  ADD KEY missions_queue (status, lease_until);
`;
