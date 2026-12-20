// Interface language chosen by the account ("id" or "en"), so it follows the user to other devices; NULL = not chosen yet.
export default `
ALTER TABLE users
  ADD COLUMN lang varchar(2) NULL;
`;
