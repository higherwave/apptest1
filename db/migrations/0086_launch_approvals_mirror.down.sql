-- The copied rows stay in the shared tables (0085's down removes the tables themselves); only the function goes.
drop function delivery.mirror_launch_approvals(uuid);
