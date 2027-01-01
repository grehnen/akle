-- Whether other players can ask the account to be friends (ADR 0011). On for every account already
-- there, and for one that the Worker already live creates, as it doesn't name the column. Asking
-- checks it in the statement that stores the request (`requestFriend`).
ALTER TABLE accounts ADD COLUMN accepts_friend_requests INTEGER NOT NULL DEFAULT 1
  CHECK (accepts_friend_requests IN (0, 1));
