# Reviewed Unit Admin delegates — draft, not deployed

Each existing function is patched explicitly, leaving the shared Site Admin predicate unchanged. Unit Admin assignment also grants ordinary Adult Leader if absent, with a separate audit entry; revocation retains Adult Leader. No existing account is reassigned. Site Admin controls new permission groups. Member administration is mandatory. Permanent deletion, integrations and backup configuration remain Site Admin only. Additional module review and UI/testing still required.

- members: `public.create_toolbox_member` — 20261127001100_admin_member_management.sql
- members: `public.list_toolbox_access_requests` — 20261127001300_admin_selected_roles.sql
- members: `public.update_toolbox_member_name` — 20261127001200_member_lifecycle.sql
- members: `public.revoke_toolbox_member_role` — 20261127001200_member_lifecycle.sql
- members: `public.set_toolbox_member_active` — 20261127001410_parent_lifecycle_safeguards.sql
- members: `public.set_toolbox_family_relationship` — 20261127001410_parent_lifecycle_safeguards.sql
- members: `public.remove_toolbox_family_relationship` — 20261127001410_parent_lifecycle_safeguards.sql
- members: `public.review_toolbox_access` — 20261127001410_parent_lifecycle_safeguards.sql
- members: `public.record_toolbox_scout_consent` — 20261129004900_scout_account_pilot.sql
- members: `public.list_toolbox_scout_consent` — 20261129004900_scout_account_pilot.sql
- members: `public.grant_toolbox_scout_role` — 20261129004900_scout_account_pilot.sql
- members: `public.review_toolbox_scout_access` — 20261129004900_scout_account_pilot.sql
- members: `public.grant_toolbox_member_role` — 20261201009400_parent_before_scout.sql
- members: `public.approve_toolbox_member_request` — 20261201009400_parent_before_scout.sql
- patrols: `public.save_toolbox_patrol` — 20261128002400_patrol_meal_planning.sql
- patrols: `public.assign_toolbox_patrol` — 20261128002400_patrol_meal_planning.sql
- patrols: `toolbox_private.can_edit_meal_patrol` — 20261128002500_meal_plan_patrol_access.sql
- patrols: `public.get_toolbox_patrol_roster` — 20261128002700_patrol_roster.sql
- patrols: `public.save_toolbox_patrol_leadership` — 20261128002700_patrol_roster.sql
- patrols: `public.get_toolbox_scout_responsibility` — 20261203011200_multiple_member_positions.sql
- patrols: `public.save_toolbox_scout_responsibility` — 20261203011200_multiple_member_positions.sql
- patrols: `public.save_toolbox_scout_positions` — 20261203011200_multiple_member_positions.sql
- patrols: `public.get_toolbox_patrol_roster_positions` — 20261203011200_multiple_member_positions.sql
- members: `public.get_toolbox_adult_positions` — 20261203011200_multiple_member_positions.sql
- members: `public.save_toolbox_adult_positions` — 20261203011200_multiple_member_positions.sql
- members: `public.save_toolbox_adult_position_list` — 20261203011200_multiple_member_positions.sql
- announcements: `public.can_manage_toolbox_announcements` — 20261203011200_multiple_member_positions.sql
- communications: `toolbox_private.chat_admin` — 20261202010900_chat_room_safeguards.sql
