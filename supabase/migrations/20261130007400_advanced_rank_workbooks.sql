-- 074: Extend existing rank note IDs to Star, Life, and Eagle.
-- Preserve all previous requirements, rows, versions, RLS, and RPC permissions.
alter table public.toolbox_advancement_answers
 drop constraint toolbox_advancement_answers_check,
 add constraint toolbox_advancement_answers_check check((rank_name='Scout' and requirement_id in ('1a','1b','1c','1d','1e','1f','2a','2b','2c','2d','3a','3b','4a','4b','5','6a','6b','7'))
   or (rank_name='Tenderfoot' and requirement_id in ('1a','1b','1c','2a','2b','2c','3a','3b','3c','3d','4a','4b','4c','4d','5a','5b','5c','5d','6a','6b','6c','7a','7b','8','9','10','11'))
   or (rank_name='Second Class' and requirement_id in ('1a','1b','1c','2a','2b','2c','2d','2e','2f','2g','3a','3b','3c','3d','4','5a','5b','5c','5d','6a','6b','6c','6d','6e','7a','7b','7c','8a','8b','8c','8d','8e','9a','9b','10','11','12'))
   or (rank_name='First Class' and requirement_id in ('1a','1b','2a','2b','2c','2d','2e','3a','3b','3c','3d','4a','4b','5a','5b','5c','5d','6a','6b','6c','6d','6e','7a','7b','7c','7d','7e','7f','8a','8b','9a','9b','9c','9d','10','11','12','13'))
   or (rank_name='Star' and requirement_id in ('1','2','3','4','5','6a','6b','7','8'))
   or (rank_name='Life' and requirement_id in ('1','2','3','4','5','6','7','8'))
   or (rank_name='Eagle' and requirement_id in ('1','2','3','4','5','6','7')));
