"use strict";
// Public, member-friendly release notes; append new entries in chronological order.
// Dates are Eastern calendar dates. Source commit hashes are retained for maintenance,
// not displayed. Group related commits and never include private member data.
const basecampReleaseHistory=[
  [
    "2026-11-27",
    true,
    "The beginning of Troop 120 Basecamp",
    "Development began with the Troop 120 Toolbox foundation: a private, member-oriented portal for troop planning, communication, resources and administration.",
    "1f28a78"
  ],
  [
    "2026-11-27",
    true,
    "Google sign-in and controlled troop access",
    "Account sign-in, requests for access, verified membership, role assignment and administrator review established the foundation for the portal.",
    "db52ce7"
  ],
  [
    "2026-11-27",
    false,
    "Accounts & Members",
    "A unified member and account directory added filtering, member creation and editing, access review, and administrator-controlled roles.",
    "0e1a002"
  ],
  [
    "2026-11-27",
    true,
    "Family access and My Scouts",
    "Verified family relationships, parent account access and the My Scouts family dashboard gave parents their own login and a way to view linked Scouts.",
    "cb93152"
  ],
  [
    "2026-11-27",
    true,
    "Pictures & Albums",
    "The troop's existing photo archive was brought into a gallery. Album covers, dates, categories and administrator editing made the collection easier to explore and maintain.",
    "a4ba286"
  ],
  [
    "2026-11-27",
    false,
    "Dedicated administration workspace",
    "Administrative tools moved into their own navigation area. Album management and category controls became more compact.",
    "6cd894e"
  ],
  [
    "2026-11-27",
    true,
    "Troop documents and calendar",
    "Searchable Troop Bylaws and the annual Troop Calendar were added, with controlled refresh from their source documents.",
    "822ecfe"
  ],
  [
    "2026-11-27",
    false,
    "Stationary left navigation",
    "Desktop navigation was designed to remain available while members read or scroll through long pages.",
    "9ecae2d"
  ],
  [
    "2026-11-27",
    true,
    "BAND event integration",
    "Upcoming Events gained BAND calendar information, event links, a month selector and optional PLC and parent meeting visibility. Regular troop meetings were filtered from the default event view.",
    "395735d"
  ],
  [
    "2026-11-27",
    false,
    "Troop announcements",
    "Administrator-managed troop announcements were introduced with smoother transitions and a consistent header layout.",
    "f4db42a"
  ],
  [
    "2026-11-27",
    true,
    "Eagles Nest",
    "An Eagle Scout honor roll was added to recognize Troop 120's Eagle Scouts, with a four-column layout and administrator tools to add or correct records.",
    "72dca49"
  ],
  [
    "2026-11-28",
    false,
    "Leadership workspace and Upcoming Events",
    "Leadership gained a dedicated submenu; the former Home view became Upcoming Events. Administrators gained a configurable default navigation order.",
    "f4e62e4"
  ],
  [
    "2026-11-28",
    true,
    "Patrol Management and Meal Planning",
    "Patrol-specific planning brought together menus, duty rosters and shopping lists, with shared saved plans and printing.",
    "606405c"
  ],
  [
    "2026-11-28",
    false,
    "Patrol tools expanded",
    "Patrol rosters, assigned leadership positions, daily campsite duties, attendance counts and compact shopping and printing controls were added. Access follows authorized patrols and family links.",
    "b258076"
  ],
  [
    "2026-11-29",
    true,
    "Resource library and administration",
    "Troop resources were consolidated into a dedicated library. Administrators gained category management and document organization tools.",
    "4bc12d5"
  ],
  [
    "2026-11-29",
    false,
    "Troop leadership positions and issue reporting",
    "Scout profiles gained troop positions of responsibility. Members gained a way to report Basecamp issues to administrators.",
    "f04bed7"
  ],
  [
    "2026-11-29",
    true,
    "Introducing Troop 120 Basecamp",
    "The portal was renamed from Troop Toolbox to Troop 120 Basecamp. A refreshed visual identity and a dedicated Scoutbook Plus shortcut followed.",
    "f2e1706"
  ],
  [
    "2026-11-29",
    true,
    "Activity-specific Packing Lists",
    "Packing lists for different outing types gained categorized documents, clear checklists, printing, and administration tools for document names and categories.",
    "dd88133"
  ],
  [
    "2026-11-29",
    false,
    "Certificate Builder",
    "The Troop Certificate Builder became directly accessible from the Resources submenu.",
    "4f30bb4"
  ],
  [
    "2026-11-29",
    true,
    "PLC Agendas and Meeting Plans",
    "Dedicated year-based archives were introduced for PLC agendas and troop meeting plans, with document previews and original-document access.",
    "c9f005a"
  ],
  [
    "2026-11-29",
    false,
    "Resource viewers expanded",
    "Electronic Use Policy became searchable, Trail to Eagle gained a document library, and Camping Gear gained spreadsheet preview support.",
    "0475dc3"
  ],
  [
    "2026-11-29",
    true,
    "Monthly leadership reports",
    "Position-based reports support PLC preparation, authorized leadership oversight, and verified parents helping their linked Scouts, including Scouts without their own login.",
    "00d5ca2"
  ],
  [
    "2026-11-29",
    false,
    "PLC Minutes archive",
    "A named, dated minutes archive with a rich-text editor and meeting headings was introduced, subject to existing access permissions.",
    "1623d5c"
  ],
  [
    "2026-11-29",
    true,
    "My Advancement",
    "Individual rank workbooks for Scout through First Class introduced requirement study topics and saved notes. Scoutbook remains the official advancement record.",
    "f9ff48f"
  ],
  [
    "2026-11-29",
    false,
    "Merit badge workbooks",
    "Scouts and authorized linked parents gained badge imports, a merit badge overview and requirement notes. Staff review remains role-scoped.",
    "9ed19fa"
  ],
  [
    "2026-11-29",
    true,
    "Controlled Alpha rollout",
    "Basecamp moved beyond fictional-data development into a limited rollout for individually approved troop members, with verified membership and guardian permission safeguards.",
    "004bd77"
  ],
  [
    "2026-11-29",
    false,
    "Improved onboarding and family management",
    "Role-first onboarding, verified family links, stable account and member identities, and clearer guardian permission management were added. Inactive members gained a separate administrative view.",
    "f1361d7"
  ],
  [
    "2026-11-29",
    false,
    "Shared Scout advancement and parent editing",
    "Authorized parents can work with the same Scout workbook even when the Scout has no login. Parent editing defaults to read-only until deliberately enabled; merit badge imports include Scoutmaster discussion guidance.",
    "8768001"
  ],
  [
    "2026-11-29",
    true,
    "New Scouts & Parents",
    "A dedicated family orientation area gained a searchable Parent & Scout Handbook.",
    "bb3c317"
  ],
  [
    "2026-11-29",
    false,
    "Troop branding and payments",
    "Approved Troop 120 branding was added, along with a Venmo payment resource and clearer resource navigation.",
    "1edb595"
  ],
  [
    "2026-11-29",
    false,
    "My Settings and Google Integrations",
    "Personal navigation preferences and a dedicated administration area for Google document integrations were added.",
    "47c83e2"
  ],
  [
    "2026-11-29",
    true,
    "Basecamp Dashboard",
    "A pinned dashboard brings together troop metrics, upcoming events, announcements, quick links and leadership documents. The header features the next outing and countdown.",
    "da28a15"
  ],
  [
    "2026-11-29",
    false,
    "Personal color schemes",
    "Eight color schemes let each account personalize the appearance of Basecamp across devices.",
    "06aa9d4"
  ],
  [
    "2026-11-29",
    false,
    "Patrol checklists and event-based meal planning",
    "Patrols gained a Chuck Box Checklist, event-date-based menus and duties, and a compact shopping checklist with assigned shoppers.",
    "b85315c"
  ],
  [
    "2026-11-29",
    false,
    "Adult troop and committee positions",
    "Adult position assignments were introduced separately from login permissions.",
    "02bdd4d"
  ],
  [
    "2026-11-30",
    false,
    "Scoutmaster communications and account review",
    "A Scoutmaster conversation inbox with safeguarded family routing and administrator pending-request indicators were added.",
    "7f421e3"
  ],
  [
    "2026-11-30",
    false,
    "Advancement Playbook and Themed Modules",
    "Learning resources moved into the My Advancement Playbook, including the Scout Study Guide. Themed Modules were added to PLC & Leadership.",
    "6534f85"
  ],
  [
    "2026-11-30",
    false,
    "Orientation Slideshow",
    "A ten-slide parent orientation became available directly in Basecamp, with slide selection, navigation and fullscreen viewing.",
    "801f6b0"
  ],
  [
    "2026-11-30",
    false,
    "Stationary submenus",
    "All desktop submenu columns now remain available while long documents and pages scroll independently.",
    "c78e929"
  ],
  [
    "2026-11-30",
    false,
    "Trail to Eagle workbook",
    "The official Eagle Scout Workbook was added to the Trail to Eagle document viewer, with access to the original PDF.",
    "ad4a925"
  ],
  [
    "2026-11-30",
    true,
    "Welcome and First Campout Gear",
    "New Scouts & Parents gained a dedicated Welcome page explaining the troop, Scouting, Basecamp, BAND and Scoutbook, plus a practical first-campout gear guide.",
    "30c9392"
  ],
  [
    "2026-11-30",
    false,
    "Personal Quick Access",
    "My Settings gained up to six individually selected dashboard shortcuts, with custom ordering and a default-reset option.",
    "f3346db"
  ],
  [
    "2026-11-30",
    false,
    "Eagles Nest and dashboard updates",
    "The Eagles Nest header gained a transparent Eagle Scout patch. The dashboard's Reports card was replaced with PLC Minutes.",
    "8412e28"
  ],
  [
    "2026-11-30",
    false,
    "What's New",
    "A dated history of Basecamp changes and milestones is available in an overlay from the profile menu.",
    null
  ],
  [
    "2026-11-30",
    false,
    "What's New header shortcut",
    "A compact gold bugle opens the What's New history directly from the header.",
    null
  ],
  [
    "2026-11-30",
    false,
    "More Quick Access shortcuts",
    "Choose from expanded Basecamp pages, ranks, Playbook links, packing lists, account tools and authorized patrol and administration tools, with up to six favorites.",
    null
  ],
  [
    "2026-11-30",
    false,
    "Drag-and-drop Quick Access",
    "My Settings now previews the selected shortcuts as dashboard-style tiles. Drag them into your preferred order before saving.",
    null
  ],
  [
    "2026-11-30",
    false,
    "Simplified Quick Access choices",
    "The shortcut picker now focuses on troop-facing pages, resources and authorized patrol tools. Administration and profile-menu actions remain in their dedicated menus.",
    null
  ],
  [
    "2026-11-30",
    false,
    "Updated default Quick Access",
    "The troop-wide default shortcuts are Scoutbook Plus, Troop Website, Welcome, Electronic Use Policy, Venmo and Leadership Reports. Personal choices remain yours to customize.",
    null
  ],
  [
    "2026-11-30",
    false,
    "Youth-led announcements",
    "Senior Patrol Leaders and Assistant Senior Patrol Leaders can manage troop announcements through their own accounts, without access to other administrative tools.",
    null
  ],
  [
    "2026-11-30",
    false,
    "Logged In dashboard count",
    "The dashboard shows the approximate number of unique connected troop accounts, refreshing every 30 seconds without displaying member identities.",
    null
  ],
  [
    "2026-11-30",
    false,
    "Issue Messages",
    "Report Issues to Admins now includes an in-app message box, conversation history and replies, with protected family routing for Scout messages.",
    null
  ],
  [
    "2026-11-30",
    false,
    "Existing reports in Issue Messages",
    "The administrator Issue Messages inbox now includes original issue reports as well as new conversations. Eligible older adult reports support replies.",
    null
  ],
  [
    "2026-11-30",
    false,
    "Scoutbook advancement report upload",
    "Administrators can privately upload and manage a Scoutbook Plus advancement CSV. Reports are staged for future field mapping without changing official advancement records.",
    null
  ],
  [
    "2026-11-30",
    false,
    "Native Scoutbook export support",
    "The advancement upload recognizes Scoutbook Plus Individual Advancement Record CSV files with repeated Scout sections, as well as ordinary rectangular CSV exports.",
    null
  ],
  [
    "2026-11-30",
    true,
    "Scoutbook advancement integration",
    "Confirmed Scoutbook reports add completion dates and rank progress to My Advancement and display earned and in-progress merit badges, including Eagle-required category progress. Personal notes are preserved.",
    null
  ],
  [
    "2026-11-30",
    false,
    "Complete rank trail and focused merit badge workbooks",
    "Star, Life and Eagle are now available in My Advancement. Earned merit badges stay in Scoutbook totals while the active merit badge list shows only unfinished and personal workbooks.",
    null
  ],
  [
    "2026-11-30",
    false,
    "Advancement report dashboard card",
    "The dashboard displays the last Scoutbook upload date, report filename when appropriate, and publication status. Administrators can open Scoutbook Integration directly.",
    null
  ],
  [
    "2026-11-30",
    false,
    "Cleaner advancement report dashboard card",
    "The Advancement Report Last Uploaded card now focuses on the upload date and report status, without displaying the filename.",
    "6fef9db"
  ],
  [
    "2026-11-30",
    false,
    "Completed merit badges in Overview",
    "Completed merit badges and their official completion dates appear in Overview without Open controls. The working list remains focused on unfinished badges.",
    "33cdeb9"
  ],
  [
    "2026-11-30",
    false,
    "Eagle-required merit badge highlighting",
    "Eagle-required badges are distinguished by a gold accent and an inline label on unfinished badge rows. Completed Merit Badges shows total, Eagle and elective counts.",
    "ad3e46a"
  ],
  [
    "2026-11-30",
    false,
    "Star, Life and Eagle rank reference pages",
    "The three upper ranks now display requirements, Scoutbook completion dates and progress without personal note boxes or editing controls. Scout through First Class remain interactive workbooks; previously saved notes are preserved.",
    "0981483"
  ],
  [
    "2026-11-30",
    false,
    "More compact My Advancement navigation",
    "Rank menu spacing is reduced, the section heading is designed to fit on one line, and rank progress cards show a percentage and recorded requirement count without redundant messages.",
    "0981483"
  ],
  [
    "2026-11-30",
    false,
    "Clearer shared family relationships",
    "Accounts & Members lists linked Scouts for each adult and all linked parents or guardians for each Scout. Family grouping is a display choice, not an assignment of primary parent.",
    "0cb335d"
  ],
  [
    "2026-11-30",
    false,
    "Scout-centered family directory",
    "Families now shows each Scout with every linked parent and guardian, including shared families and siblings. All Members retains the alphabetical directory, and Unlinked Accounts highlights records needing link review.",
    "0bdc4c6"
  ],
  [
    "2026-11-30",
    false,
    "Compact, expandable family directory",
    "Scout cards start collapsed; expand a Scout to reveal smaller, indented parent and guardian rows. The Manage dialog uses less space while retaining the same administrative controls.",
    "23ff7cc"
  ],
  [
    "2026-11-30",
    false,
    "Collapsed inactive Scout section",
    "Inactive Scouts stay collapsed below Add Member until an administrator expands the section. The heading shows the number of matching inactive Scouts.",
    "8abd1e6"
  ],
  [
    "2026-11-30",
    true,
    "More ways to sign in to Basecamp",
    "The normal login page now offers Google, email verification codes, and email with a password. New users can create an account, verify their email, and request troop access. Passwords are optional; existing members can set or change one in My Profile. Administrator approval is still required for new troop access.",
    "9ae36d2"
  ],
  [
    "2026-11-30",
    false,
    "Simpler account menu",
    "Approved members no longer see My access in the account menu or the access-request button in My Profile. New accounts can still request troop access and check their approval status. Administrators retain access to request history in Accounts & Members.",
    "55d2ece"
  ],
  [
    "2026-11-30",
    false,
    "Attendance under PLC & Leadership",
    "Authorized leaders can take attendance by patrol for meetings, campouts, service projects and other activities, save historical sheets and correct recorded attendance.",
    "f0f559f"
  ],
  [
    "2026-11-30",
    false,
    "Configurable attendance activity types",
    "Administrators can add, rename, retire and restore activity types. Attendance uses the active type list while historical sheets retain their original type links.",
    "9b05544"
  ],
  [
    "2026-11-30",
    false,
    "Administrator attendance cleanup",
    "Administrators can permanently delete an incorrect attendance sheet from Administration > Attendance after confirming the individual record. Deletion is audited and leaves other sheets and activity types unchanged.",
    "f1fe5ff"
  ],
  [
    "2026-11-30",
    false,
    "Attendance history filters",
    "Find attendance sheets by activity name, type or date range, with newest, oldest or name sorting. Filters search the full saved history in both PLC & Leadership and Administration.",
    "4873c79"
  ],
  [
    "2026-11-30",
    false,
    "Attendance in Quick Access",
    "Attendance can be selected as a personal dashboard shortcut and opens the attendance tool directly. Existing attendance permissions still apply.",
    "67e0bc0"
  ],
  [
    "2026-11-30",
    false,
    "Updated default Quick Access layout",
    "The default shortcuts are now Attendance, Troop Website, Welcome, Electronic Use Policy, Venmo and Leadership Reports, in that order. Existing personal selections are preserved; Scoutbook Plus remains available as an optional shortcut.",
    "cf9e653"
  ],
  [
    "2026-11-30",
    false,
    "Automatic partial merit badge workbooks",
    "Open a merit badge reported in progress by Scoutbook to load its matching requirement workbook and personal notes automatically. Existing workbook editions and notes are preserved. Earned badges move to Completed Merit Badges after a published report update. The BIAR report provides badge-level progress only; individual requirement sign-offs cannot be inferred.",
    "6627288"
  ],
  [
    "2026-11-30",
    false,
    "Merit Badge In-Progress Report upload",
    "Administrators can upload a separate Merit Badge In-Progress Report alongside the Advancement Report in Scoutbook Integration. The two original CSV files are stored privately and independently.",
    "be983db"
  ],
  [
    "2026-11-30",
    false,
    "Merit badge requirement progress indicators",
    "Matching published Merit Badge In-Progress Reports show complete and incomplete requirements beside workbook rows. Choice options and ambiguous numbering are handled separately. Personal notes and official Scoutbook records remain unchanged.",
    "merit-badge-presumed-complete"
  ],
  [
    "2026-11-30",
    false,
    "Guided Scoutbook report updates",
    "Scoutbook Integration now provides numbered steps for uploading both CSV reports, reviewing Scout matches, publishing, and verifying My Advancement. Existing reports can be reused when current. Clearing published data is kept separate from the routine workflow.",
    "scoutbook-guided-steps"
  ],
  [
    "2026-11-30",
    false,
    "Merit badge report export guide",
    "Step 2 of Scoutbook Integration includes expandable instructions for the exact Unit Merit Badge In-Progress Report settings. Select In-Progress Show Uncomplete Requirements and export CSV so Basecamp interprets the remaining requirements correctly.",
    "scoutbook-merit-report-guide"
  ],
  [
    "2026-11-30",
    false,
    "Advancement report export guide",
    "Step 1 now includes expandable instructions for the Scouts BSA Individual Advancement Record CSV: select all Scouts, sort by Last Name, Nick Name, and export CSV. This helps ensure all Scouts can be matched across both reports.",
    "scoutbook-advancement-report-guide"
  ],
  [
    "2026-11-30",
    false,
    "SB Reports dashboard card",
    "The dashboard now shows independent Advancement and Merit Badge report upload dates in a single compact two-column SB Reports card. Only upload dates are shared with approved troop members.",
    "dashboard-sb-reports"
  ],
  [
    "2026-11-30",
    false,
    "Automatic Scoutbook report publishing",
    "Verified BSA Member ID links are saved independently of reports. Upload either CSV to publish matching Scoutbook data automatically; only new or conflicting matches require administrator review. Unmatched or omitted Scouts are not guessed, and personal notes remain untouched.",
    "scoutbook-automatic-publication"
  ],
  [
    "2026-11-30",
    false,
    "Quartermaster inventory",
    "PLC & Leadership now includes a simple Quartermaster equipment list with check-out, check-in, condition, missing equipment and history. Administrators and the assigned Quartermaster can add, edit, archive and restore inventory records. Authorized youth leaders and adults manage transactions; other approved troop members can view inventory.",
    "quartermaster-inventory"
  ],
  [
    "2026-11-30",
    false,
    "Quartermaster inventory management access",
    "The Scout assigned as Quartermaster can open Manage Inventory from PLC & Leadership to add, edit, archive and restore equipment. This permission follows the troop position and does not grant other administration access.",
    "quartermaster-delegated-catalog"
  ],
  [
    "2026-11-30",
    false,
    "Quartermaster starter inventory",
    "The Quartermaster inventory is pre-populated with 34 common troop equipment suggestions. Verify their actual condition before checkout, fill in equipment IDs or locations, and archive anything the troop does not own. Existing items are preserved.",
    "quartermaster-starter-inventory"
  ],
  [
    "2026-11-30",
    false,
    "Compact Quartermaster inventory",
    "Both Quartermaster inventory screens now group equipment into collapsible categories, closed by default. Expand or collapse all, search and filter with automatic expansion, and use compact rows with secondary actions in a three-dot menu. Printing includes all matching equipment, even in closed categories.",
    "quartermaster-compact-categories"
  ],
  [
    "2026-12-01",
    false,
    "My Advancement rank overview",
    "My Advancement opens to an Overview above Scout. It lists all seven ranks with Scoutbook completion percentages, earned dates, progress bars and a link to each rank's requirements. Personal notes do not count toward official progress, and unreported ranks are distinguished from 0%.",
    "advancement-rank-overview"
  ],
  [
    "2026-12-01",
    false,
    "Advancement navigation hierarchy",
    "The My Advancement and Merit Badges Overview entries stand out, with individual ranks and badges indented and set in smaller, lighter text. Existing rank links, badge scrolling and Eagle-required accents remain unchanged.",
    "advancement-nav-hierarchy"
  ],
  [
    "2026-12-01",
    false,
    "Mobile Quick Access",
    "Mobile Basecamp now allows up to four shortcuts in a two-column layout, with mobile-only customization saved on your device. Desktop retains six account-synced shortcuts and is not changed by mobile edits.",
    "mobile-quick-access-four"
  ],
  [
      "2026-12-01",
      true,
      "Basecamp Mobile Web App",
      "Basecamp reaches a major milestone with a dedicated mobile web app preview. Scouts, parents and leaders can access troop tools through a phone-friendly interface, with personalized mobile Quick Access and home-screen installation support on compatible devices. The mobile experience shares Basecamp's existing accounts and permissions while preserving the desktop layout. Mobile remains in Alpha testing.",
      "mobile-web-app-milestone"
  ],
  [
    "2026-12-01",
    false,
    "Mobile App QR code in desktop header",
    "Scan the Mobile App QR code beside the Next Outing countdown to open Basecamp's mobile preview directly on a phone. Select the code to enlarge it. The compact code uses muted sage and forest-green colors to blend into the header, with a high-contrast enlarged version for easier scanning. The existing outing details and countdown remain intact; the code is hidden on smaller screens and in mobile mode.",
    "mobile-app-header-qr"
  ],
  [
    "2026-12-01",
    false,
    "Mobile Quick Access defaults",
    "Mobile accounts without a personal selection now start with Attendance, Leadership Reports, PLC Minutes and Chuck Box Packing List, independently of desktop settings. Existing saved mobile choices remain unchanged, and Use Default restores the four mobile shortcuts.",
    "mobile-quick-access-independent-defaults"
  ],
  [
    "2026-12-01",
    false,
    "Install Basecamp on your phone",
    "The mobile sign-in screen now offers an Install Basecamp button. Supported browsers can show their own installation confirmation; iPhone, iPad and browsers without a ready prompt receive home-screen instructions. Installation is optional and uses the same account and troop permissions. Installed app launches hide the install button.",
    "mobile-install-login"
  ],
  [
    "2026-12-01",
    true,
    "Troop 120 Basecamp enters Beta",
    "Basecamp graduates from Alpha to a controlled Beta release for approved Scouts, parents and leaders. The desktop portal and mobile web app are now in Beta, bringing together troop resources, advancement, leadership, inventory, patrol planning and more. Existing accounts, saved information, role permissions and guardian approval requirements remain in place. Member feedback and testing continue as we prepare for general release.",
    "basecamp-beta-release"
  ],
  [
    "2026-12-01",
    false,
    "Troop Settings and customizable logo",
    "Appearance is now Troop Settings. Administrators can preview and publish a new public troop logo or restore the original. The logo appears in the desktop and mobile headers and welcome pages. The existing troop-wide navigation order and personal settings remain unchanged.",
    "troop-settings-branding"
  ],
  [
    "2026-12-01",
    false,
    "Resource Center",
    "Resources now opens a visual directory of the six remaining troop resources, with direct links to their existing pages and tools. Uniform Guide is no longer offered in Resources or Quick Access. The Resources shortcut opens the new directory.",
    "resource-center"
  ],
  [
    "2026-12-01",
    false,
    "Guided Leadership Reports",
    "Monthly PLC reports now explain their purpose, identify the Scout and assigned position (and patrol when applicable), and provide position-specific examples of what to report. The three questions, required accomplishment field, and existing reporting permissions remain unchanged.",
    "guided-leadership-reports"
  ],
  [
    "2026-12-01",
    false,
    "Simplified leadership report selection",
    "The leadership report dropdown shows the position and Scout name without account prefixes or submission status. Submission status remains visible on the selected report.",
    "leadership-report-dropdown"
  ],
  [
    "2026-12-01",
    false,
    "Leadership Reports archive",
    "Reports opens with submitted reports, newest month first, and filters for month, position and Scout name. Eligible Scouts and linked parents can select Submit New Report; open an existing report to review or update it. The guided editor and monthly submission rules remain in place.",
    "leadership-reports-archive"
  ],
  [
    "2026-12-01",
    false,
    "Leadership report autosave",
    "All three report fields automatically save as you type. New reports are private drafts until explicitly submitted; drafts can be reopened from report history. Edits to submitted reports save automatically, and existing reporting access remains unchanged.",
    "leadership-report-autosave"
  ],
  [
    "2026-12-01",
    false,
    "Trip Planner",
    "A dedicated planning workspace for Adult Leaders, Administrators, SPL and ASPL. Start from a BAND event or create a manual plan, track travel, costs, transportation, administrative preparations, safety and itinerary. General fields autosave; adult-only details remain restricted. Google Docs synchronization requires one-time administrator setup.",
    "trip-planner"
  ],
  [
    "2026-12-01",
    false,
    "Compact Trip Planner layout",
    "Reduced excess spacing and reorganized desktop planning fields, transportation rows and administrative tasks into a more compact layout. Mobile controls retain comfortable touch targets. All saved fields and Google Docs synchronization are unchanged.",
    "compact-trip-planner"
  ],
  [
    "2026-12-01",
    false,
    "Simplified trip details",
    "Removed Sunrise, Sunset and Sources of Drinking Water from the Trip Planner form. Prior saved values are preserved, and the revised Google Docs mapping supports both older copies and the streamlined template.",
    "simplified-trip-details"
  ],
  [
    "2026-12-01",
    false,
    "Travel Plan layout",
    "Departure Time appears immediately beneath Departure Location, and Pickup Time immediately beneath Pickup Location. Both pairs stay together on narrow screens. Saved data and Google Docs synchronization are unchanged.",
    "travel-location-time-pairs"
  ],
  [
    "2026-12-01",
    false,
    "Three-column Travel Plan",
    "Destination Name and Destination Address now appear to the right of the pickup location and time on wider screens, with paired fields retained on smaller screens.",
    "travel-destination-column"
  ],
  [
    "2026-12-01",
    false,
    "Trip Planner Layout Editor",
    "Administrators can prototype the desktop form without modifying trip data. Drag fields, resize widths, adjust text-area heights, reorder sections, preview a clean layout and copy or import a browser-local draft. Publishing a shared permanent layout requires a separate reviewed update.",
    "trip-layout-editor"
  ],
  [
    "2026-12-01",
    false,
    "Precise Trip Planner layout positioning",
    "The temporary Layout Editor now uses explicit row and column positions instead of automatic packing. Drag fields into empty grid spaces, leave gaps, resize without moving neighboring fields, or enter exact row and column coordinates. Existing layout drafts convert automatically.",
    "trip-layout-positioning"
  ],
  [
    "2026-12-01",
    false,
    "Permanent Trip Planner Layout Editor",
    "The approved custom arrangement is the default Trip Planner layout. Administrators can open Edit Layout under Administration > Google Integrations > Trip Planner, preview and publish future changes for everyone, or copy/import a layout backup. Existing trip records and Google Docs synchronization are unchanged.",
    "trip-layout-publishing"
  ],
  [
    "2026-12-01",
    false,
    "Complete Accounts & Members directory",
    "The default Families view now includes adults without linked Scouts and accounts without member records in separate manageable groups. Inactive standalone adults remain below Add Member. Family relationships and permissions are unchanged.",
    "standalone-adult-directory"
  ],
  [
    "2026-12-01",
    false,
    "Parent access before Scout registration",
    "Administrators can assign Parent / guardian to an active adult with a verified linked account even if their Scout is not yet registered. New parent approvals can select Link Scout later. Scout-specific records still require a verified family relationship; existing leader and administrator roles are preserved.",
    "parent-before-scout"
  ],
  [
    "2026-12-01",
    false,
    "Link a new account to an existing member",
    "Account approvals now favor linking an existing membership UID and show login status and possible duplicate records. Adding a member does not require a login. Scoutbook Step 3 and Step 4 can publish both already-stored reports for a newly added Scout; only previously verified matches are preselected, and changes to verified links require extra confirmation.",
    "existing-member-account-link"
  ],
  [
    "2026-12-01",
    false,
    "Meeting Plans on mobile",
    "Meeting Plans is available under PLC & Leadership in the mobile web app, alongside PLC Agendas and PLC Minutes. Existing document access and desktop navigation remain unchanged.",
    "mobile-meeting-plans-navigation"
  ],
  [
    "2026-12-01",
    false,
    "Mobile navigation cards and direct shortcuts",
    "PLC & Leadership, My Advancement and My Patrol now use large forest-green cards with gold labels and a clear Back button. Packing Lists uses smaller cards for categories and documents. Quick Access and dashboard document shortcuts open the requested page directly; the desktop layout and account permissions remain unchanged.",
    "mobile-navigation-cards-and-shortcuts"
  ],
  [
    "2026-12-01",
    false,
    "Select a Scout in mobile My Advancement",
    "Adult leaders and administrators now choose a Scout from the dropdown before viewing rank advancement or merit badges on mobile, even when they have one linked Scout. Scouts and parent-only accounts retain their existing direct access, and desktop behavior and permissions are unchanged.",
    "mobile-advancement-scout-picker"
  ],
  [
    "2026-12-01",
    false,
    "Rank completion on mobile cards",
    "Rank Advancement cards now show a small Scoutbook completion percentage at the bottom for the selected Scout, matching the rank overview. Earned ranks show 100%; missing requirement data is marked Not reported. Desktop navigation is unchanged.",
    "mobile-rank-card-progress"
  ],
  [
    "2026-12-01",
    false,
    "Merit badge progress cards on mobile",
    "Partial merit badges use the same green and gold cards as rank advancement, with a small Scoutbook percentage at the bottom. Completed merit badges appear in a separate alphabetical list with recorded dates and 100% completion. Changing Scouts refreshes both sections; desktop and Scoutbook permissions are unchanged.",
    "mobile-merit-badge-progress-cards"
  ],
  [
    "2026-12-01",
    false,
    "Silver Eagle-required merit badge cards",
    "Mobile Eagle-required merit badge cards and their alternative options use bright silver borders, names, emblems and completion percentages. Elective merit badges retain their gold-yellow accents. The completed list and desktop navigation are unchanged.",
    "mobile-silver-eagle-badge-borders"
  ],
  [
    "2026-12-01",
    false,
    "Pictures & Albums on mobile",
    "The mobile bottom navigation now includes Photos. Members can browse existing troop albums, filter by year and event type, and open Google Photos from a phone-friendly gallery. Existing album permissions and desktop navigation are unchanged.",
    "mobile-photos-gallery"
  ],
  [
    "2026-12-01",
    false,
    "Matching mobile Home colors",
    "Home now matches the forest-green and gold mobile navigation cards. Upcoming Events, Announcements, Quick Access, and the full event list share the same palette. Desktop styling and existing functionality are unchanged.",
    "mobile-home-colors"
  ],
  [
    "2026-12-01",
    false,
    "Refined mobile Home styling",
    "Home returns to light, readable event and announcement cards with subtle gold accents. Quick Access keeps matching green and gold buttons. Desktop styling and navigation are unchanged.",
    "mobile-home-light-dashboard"
  ],
  [
    "2026-12-02",
    false,
    "Patrol meal plan editing locks",
    "New Meal Plan reserves the patrol for one editor. Other members can view saved plans but cannot create, change or remove them until the editor saves and finishes, cancels, or leaves. The disabled button identifies the editor on hover; the name is also shown on mobile. An abandoned editing session expires after five minutes.",
    "patrol-meal-edit-lock"
  ],
  ["2026-12-02",false,"Troop Desk and simplified navigation","Resources is now Troop Desk. Troop Desk, PLC & Leadership and patrol pages use green navigation cards with clear back buttons instead of desktop submenus.","bbeef48"],
  ["2026-12-02",false,"Personal button colors","Choose green with gold lettering (default) or gold with green lettering in My Settings on desktop and mobile.","4c29220"],
  ["2026-12-02",false,"Administrator trip plan cleanup","Administrators can delete incorrect or test trip plans under Google Integrations > Trip Planner. Existing Google Docs are retained for manual cleanup.","4b400d7"],
  ["2026-12-02",false,"Meeting Plans document viewer","Meeting Plans now uses a PLC Agenda-style Google document preview with a secure fallback reader.","d49fa08"],
  ["2026-12-02",false,"Expanded mobile Quick Access","Mobile Quick Access now supports six shortcuts while retaining personal choices. Packing Lists moves from the bottom navigation to the account menu and remains available as a shortcut.","8681c9e"],
  ["2026-12-02",false,"Older merit badge requirement editions","My Advancement supports archived merit badge requirement editions and notes for unfinished reported requirement codes, helping Scouts continue their original badge work.","9178340"],
  ["2026-12-02",false,"Account access email notifications","Basecamp queues administrator notifications for new access requests and welcome emails for approved applicants. Email delivery depends on mailer configuration and has not yet been verified.","6f5e3dd"],
  ["2026-12-02",false,"Install the mobile app from the desktop login","The regular login screen now offers an Install Mobile App link and a QR code for computer users. Open the mobile version and follow the home-screen installation instructions before signing in. No app store is needed.","8f01f47"],
  ["2026-12-02",false,"Organized Troop Desk","Troop Desk now groups its cards into Troop Information, Planning & Preparation and Troop Services. Troop Calendar, Eagles Nest and Trip Planner are available there. Compact cards also make PLC & Leadership and patrol menus easier to scan.",""],
  ["2026-12-02",false,"Organized PLC & Leadership","PLC & Leadership now groups compact cards into Patrol Leaders’ Council, Troop Operations and Program Planning on desktop and mobile.",""],
  ["2026-12-02",false,"Ten personal button color choices","My Settings now offers ten coordinated button and text palettes with previews, saved across desktop and mobile. Desktop Quick Access and Eagle-required badge styling are unchanged.",""],
  ["2026-12-02",false,"Desktop announcement ticker","The desktop dashboard welcome header now rotates announcements from right to left, with a reading pause between messages. The existing announcement card and mobile layout remain unchanged.",""],
  ["2026-12-02",false,"Desktop announcement controls","The desktop welcome-header announcements now slide in and out in two seconds, with pause/play and previous/next controls. The dashboard announcement card and mobile view remain unchanged.",""],
  ["2026-12-02",false,"Mobile navigation and Meeting Plans","Packing Lists is removed from the mobile account menu but remains available in Quick Access. Meeting Plans can now be selected as a mobile Quick Access shortcut. Desktop navigation and saved preferences are unchanged.","mobile-meeting-plans-shortcut"],
  ["2026-12-02",false,"Rearrange mobile Quick Access by touch","In My Settings, drag any selected Quick Access button with your finger, release it over another button, and save your new order. A floating preview and drop highlight show the new position. Desktop ordering is unchanged.","mobile-quick-access-touch-reorder"],
  ["2026-12-02",false,"Improved section spacing","Troop Desk and PLC & Leadership now have more space between categories, without changing the compact buttons or color choices.",""],
  ["2026-12-02",false,"Rank patches and advancement progress labels","My Advancement now displays all seven rank patches beside the rank names. Star, Life and Eagle percentages are labeled as dated-requirement progress because the Individual Advancement Record does not export Scoutbook’s overall rank percentages.",""],
  ["2026-12-02",false,"PLC & Leadership back navigation","The Back to PLC & Leadership button now returns to the correct leadership home rather than Troop Desk, including after opening a leadership page from Quick Access on desktop or mobile.",""],
  ["2026-12-02",false,"Personalized Basecamp header","The desktop header now displays the signed-in member’s roster name and assigned leadership or adult position, when available, instead of the troop location.",""],
  ["2026-12-02",false,"Google Calendar event integration","A dedicated troop Google Calendar can be configured in Google Integrations. It works alongside BAND in upcoming events, Next Outing and meal planning once the database and Edge Function are deployed. Private feed addresses stay server-side.",""],
  ["2026-12-02",true,"Scoutbook Calendar","Scoutbook Integration includes a separate read-only calendar source. When configured and synced, events join BAND and Google Calendar in upcoming events, Next Outing and patrol menu planning. Exact cross-source duplicates are suppressed.",""],
  ["2026-12-02",false,"Trip Planner calendar sources","Trip Planner now offers upcoming events from BAND, Google Calendar and Scoutbook Calendar. Exact cross-source duplicates are suppressed, and each option identifies its source.",""],
  ["2026-12-02",true,"Event RSVP","Adult leaders can enable RSVP for a calendar event. Scouts and parents respond in Basecamp with Going or Not Going. Approved members can see the compact attendee roster and parents can respond for each linked Scout and themselves. RSVP is separate from actual attendance.",""],
  ["2026-12-02",false,"Calendar visibility","Administrators can independently show or hide the entire BAND, Google Calendar or Scoutbook event feed in Basecamp, including Upcoming Events, Next Outing, RSVP and new patrol and trip plans. Calendar synchronization and saved records are retained.",""],
  ["2026-12-02",false,"Compact RSVP names","RSVP rosters now show the member name and role together on one line, such as Name - Scout or Name - Adult Leader.",""],
  ["2026-12-02",true,"Event details and information editor","Click an event date or name to view its details and RSVP in Basecamp. Administrators and adult leaders can edit a large rich-text Event Information area with headings, lists, formatting and hyperlinks. Everyone else can read the saved information. No Google Docs setup is required.",""],
  ["2026-12-02",false,"Compact event editing","Moved the smaller Event Information Edit button to the top of the event detail screen, beside Back to Upcoming Events.",""],
  ["2026-12-02",false,"Compact event editor controls","Save Changes and Cancel now use the same compact button size as Edit on the Event Information screen.",""],
  ["2026-12-02",false,"Next Outing appearance","The Next Outing event name and date remain clickable without underlined text.",""],
  ["2026-12-02",true,"Supervised chat rooms and post moderation","Administrators can remove posts, create and pause assigned group chat rooms, verify eligible adult supervisors and review retained room history. New rooms are locked unless the verified two-leader and applicable female leadership requirements are satisfied. The original adult-only pilot remains separate.",""],
  ["2026-12-02",false,"Desktop communication shortcut","The desktop header now uses the same two-bubble Posts & Chats icon and existing unread indicators as the mobile app, just before the mobile QR code. It appears only for authorized accounts.",""],
  ["2026-12-02",false,"Desktop chat icon spacing","Moved the desktop Posts & Chats shortcut farther left from the mobile app QR code.",""],
  ["2026-12-02",false,"Grouped RSVP rosters","Going and Not Going now list adults first, then Scouts, with underlined group headings and spacing between groups.",""],
  ["2026-12-02",false,"External RSVP members","Removed role suffixes from RSVP names. Administrators can add, change and remove event-specific external attendees under External Members; their Going or Not Going responses appear separately in the roster and count toward event totals.",""],
  ["2026-12-02",false,"Announcement expiration","Announcements can now have an optional Eastern Time expiration date and time. Expired announcements automatically disappear from the Dashboard but remain editable in the announcement manager.",""],
  ["2026-12-02",false,"Compact RSVP name lists","Going and Not Going rosters now display comma-separated names under their existing Adults, Scouts and External Members headings.",""],
  ["2026-12-02",false,"Attendance save confirmation","The attendance editor now displays a green Attendance Recorded button after a successful save. Editing the activity or Scout responses restores Save Attendance; repeated unchanged saves are disabled.",""] ,
  ["2026-12-03",false,"Refined mobile Posts & Chats","A compact Posts and Chats selector, clearer post author headers, cleaner message bubbles and inline send controls give phone users more room to read and participate. Existing room access, supervision, unread indicators and moderation stay in place.",""],
  ["2026-12-03",false,"Separate expired announcement archive","Announcement management now has distinct Active Announcements and Expired Announcements lists. Expiring notices automatically move to the lower archive, where authorized managers can edit or remove them.",""],
  ["2026-12-03",false,"Scoutbook event descriptions","Scoutbook event descriptions are imported with the calendar feed and displayed in the Event Details header when available. The separate editable Event Information area is unchanged.",""],
  ["2026-12-03",false,"Scoutbook event location maps","When a map URL is available from Scoutbook, Event Details displays a Location Map link directly below the description. If Scoutbook does not supply a map URL, a Google Maps search link is built from the imported location instead. The description aligns closer to the top of the event header.",""],
  ["2026-12-03",false,"Compact Scoutbook event dates","Scoutbook event dates now use abbreviated month names in the event details and upcoming event listings, with the original dates and Eastern Time unchanged.",""],
  ["2026-12-03",false,"Multiple member positions","Administrators can select multiple troop positions for a Scout or adult. Scout patrol assignments remain separate, and each current Scout position has its own PLC reporting assignment. Existing member positions and account roles are preserved.",""],
  ["2026-12-03",false,"Stay Signed In on Mobile","Mobile users can choose to stay signed in on their device. The choice is optional and does not change desktop sign-in sessions.","524f44ad"],
  ["2026-12-03",false,"Mobile Communication Notifications","The mobile Posts & Chats shortcut displays separate unread notification indicators for posts and chats, so authorized members can see where new activity is waiting.","7c774a70"],
  ["2026-12-03",false,"Streamlined Desktop Posts & Chats","Posts and individual chat rooms are organized in a compact communication menu. Improved alignment and removal of the unnecessary Refresh button make conversations easier to navigate.","9618cf17"],
  ["2026-12-03",false,"Accounts & Members Navigation","Clicking Manage for a Scout or adult opens Member Details by default, including from the Family Directory. Accounts without a linked member continue to open Requests.","5737bb6f"],
  ["2026-12-03",false,"Improved Event Information Editor","The Event Information document scrolls inside its own editing box on desktop and mobile, keeping formatting tools and Save Changes, Cancel and Refresh outside the document's scrolling area.","51602a14"],
  ["2026-12-03",false,"Print Event Information","Use the printer icon to print the full Event Information document with its formatting, including content below the scrolling area. Navigation, RSVP information and editing controls are excluded. Editors can also print unsaved changes.","dac6ca6b"],
  ["2026-12-03",false,"Custom unit name","Administrators can enter and save the shared public unit display name under Troop Settings. The Basecamp header, dashboard, welcome branding and browser title reflect it on desktop and mobile. Existing troop identity, member data, logo and integrations remain unchanged.",""],
  ["2026-12-03",false,"Personal scrolling announcements preference","My Settings now lets members turn the desktop dashboard's scrolling announcement ticker on or off. The choice saves automatically to their own account; the regular Announcements card and other members' preferences remain unchanged.",""],
  ["2026-12-03",false,"Organized My Settings","My Settings now has a submenu for Scrolling Announcements, Color Scheme, Button Colors, Quick Access and Navigation Order. Each section opens independently, with a fixed desktop submenu and a mobile section selector. Dashboard shortcut customization opens Quick Access directly.",""],
  ["2026-12-03",false,"Easier mobile navigation and settings","The mobile account menu now provides direct access to Packing Lists, Troop Desk, New Scouts & Parents and My Scouts when authorized. All five My Settings sections are available on mobile, and the account menu scrolls without the bottom navigation obstructing Sign out. Existing permissions and sign-in methods are unchanged.",""]
,
  ["2026-12-03",false,"Administrator backup controls","Administration includes Backups, with manual encrypted backup controls and recent backup history. Weekly scheduling and retention cleanup remain off until the isolated restore is verified.","1cbbec6"],
  ["2026-12-03",false,"Event packing lists","Adult leaders can select an existing packing list when editing Event Information. The selected list appears as a direct link for members; events with no selection show no link.",""]
,
  ["2026-12-03",false,"Posts & Chats for approved members","All approved Scouts, parents and leaders can open Posts & Chats and participate in the shared troop feed. Chat rooms remain restricted to their assigned participants and required supervision. The closed adult pilot history remains separate.",""]
,
  ["2026-12-03",false,"Notification preferences","My Settings includes Notifications on desktop and mobile. Members can select individual phone notification categories; email checkboxes are disabled and marked Future Feature. Saving preferences is available, but phone notification delivery and device enrollment are not enabled yet.","9209af3"],
  ["2026-12-03",false,"Mobile Administration dropdown","Authorized administrators can select existing Administration sections from a mobile dropdown matching My Settings. Desktop navigation and account permissions are unchanged.","dfc18f0"],
  ["2026-12-03",false,"Mobile troop navigation","A three-line menu in the upper-left opens authorized troop tools. The five bottom tabs and Posts & Chats header shortcut remain available.","f14c5bc"],
  ["2026-12-03",false,"Refined mobile menus","The three-line menu opens troop tools. What\u0027s New, Read Messages and authorized Administration are available under the cogwheel. Issue-reporting shortcuts have been removed from the mobile header menus; existing records and desktop access are unchanged.","mobile-menu-refinement"]
,
  ["2026-12-03",false,"Simplified issue-reporting navigation","Report Issues to Admins and Issue Messages have been removed from the account menu and My Profile on desktop and mobile. Existing issue history remains available to authorized administrators under Administration > Issue Reports. Scoutmaster messages and Posts & Chats are unchanged.",""]
,
  ["2026-12-03",false,"One Scoutmaster per troop","The database permits one active adult Scoutmaster at a time, including additional positions. New Scoutmaster messages route to the current eligible account; earlier private conversations are not transferred. Multiple Assistant Scoutmasters are still allowed. Changes require the corresponding database migration.",""]
,
  ["2026-12-03",false,"Parent Dashboard and My Next Steps","My Scouts now provides a personal dashboard for each linked Scout, with a Scout selector for families. Scout Home includes My Next Steps: published rank progress, outstanding merit badge information, current leadership report status and preparation for the next three visible activities, including personal RSVP and linked packing lists. Existing access checks remain in place; Scoutbook is the official record. Attendance and payment summaries are not included in this version.",""]
,
  ["2026-12-03",false,"My Scouting Trail","Scouts now have a dedicated My Scouting Trail section in desktop navigation and the mobile troop menu, with a shortcut from Home. It uses the same personal dashboard and information as My Scouts for parents, but Scouts can view only their own records. Parent navigation and linked-Scout selection remain unchanged.",""],
  ["2026-12-03",false,"View As — Role Preview","Parents and guardians can preview the interface for their verified linked Scouts; administrators can explore example roles. The preview uses fictional information and cannot post, chat, edit real records or change account permissions. Exit Preview returns to your own account.",""],
  ["2026-12-03",false,"Personal dashboard cards and patrol counts","The dashboard now shows Patrols, Active Scouts and Adult Leaders, plus My Scout for parents or My Trail for Scouts with authorized rank progress. Open the card to see the full personal dashboard. Patrol navigation includes the count of active Scouts in each authorized patrol. Upcoming Events remain in the events panel.",""]
  ,["2026-12-03",false,"Merit Badge Partials on the dashboard","My Scout and My Trail now show the number of in-progress merit badges from the latest available Scoutbook report. Completed badges and personal-only workbooks are excluded. A dash indicates unavailable information rather than zero.", ""]
  ,["2026-12-03",false,"Personal advancement snapshot","My Scout and My Trail now include a rank progress bar, total merit badges earned, merit badge partials and Eagle-required category progress. The entire card remains a shortcut to the detailed dashboard.", ""]
  ,["2026-12-03",false,"Compact personal dashboard cards","The Scout name, current and next rank, and recorded next-rank requirement percentage appear together. Smaller numbers and reduced spacing make the dashboard overview row shorter.", ""]
  ,["2026-12-03",false,"Automatic attendance activity name","New attendance sheets default to Troop Meeting and use the name of a visible scheduled event beginning within 30 minutes or already in progress. All-day activities qualify while active. Existing records and manually edited names are preserved.", ""]
  ,["2026-12-03",false,"Shorter patrol navigation names","The patrol navigation shows each patrol’s name without the trailing word Patrol, followed by its authorized Scout count. Official names and patrol records remain unchanged.", ""]
  ,["2026-12-03",false,"Corrected Star, Life and Eagle progress","Rank percentages now divide completed requirements by the full rank list: Star 9, Life 8, Eagle 7. Duplicate or extra export rows do not inflate progress; earned ranks are 100%. My Advancement and the personal dashboard use the same calculation.", ""]
  ,["2026-12-04",false,"Merit badge credit in senior rank progress","Star, Life and Eagle progress estimates now count individual earned merit badges toward the appropriate Eagle-required and additional badge slots, along with other dated rank requirements. Alternative groups count once for Eagle. All advancement and personal dashboard views share the calculation.", ""]
  ,["2026-12-04",true,"Live Annual Calendar","The Troop Calendar now links to a live annual view with color-coded events, personal calendar filters, and letter-size portrait printing. Administrators can manage additional Google-hosted calendar subscriptions, event classifications, and retained history. Members see only calendars authorized for their account, and the original troop calendar and RSVP tools remain available.", "43556b9"]
  ,["2026-12-04",false,"Annual Calendar replaces the old Troop Calendar","Troop Desk and administration no longer include the spreadsheet-based Troop Calendar. Existing saved calendar shortcuts now open the Annual Calendar. Calendar Sources, Upcoming Events, event details, RSVP, and printing remain available.", ""]
  ,["2026-12-04",false,"Refined Annual Calendar controls","The Annual Calendar now has a more compact toolbar and event filters, a single Print button, and a shortcut from Upcoming Events. Administrators can switch into edit mode and open event details while members retain the read-only calendar view.","89be26ed"]
  ,["2026-12-04",false,"Easier-to-read personal rank progress","The rank progress display on My Scout and My Trail dashboard cards is larger and vertically centered for easier reading.","5043b94c"]
  ,["2026-12-04",false,"Unread Posts & Chats badges","Navigation and banner badges include unread messages from your assigned, available chat rooms as well as new troop posts. Reading a conversation clears only its own unread activity.", ""]
  ,["2026-12-04",false,"Upload Photos","Approved troop members can open the configured Google Photos contribution album from the upload icon in Pictures & Albums. Administrators can change the destination without changing the website.", ""]
  ,["2026-12-04",false,"Unread counts by chat room","Each assigned chat now has its own unread message circle. The total in Posts & Chats and the banner matches the sum of unread messages in your rooms.", ""]
  ,["2026-12-04",true,"Important announcements at login","Announcement managers can mark messages Important — Show at login. Approved members see active, unacknowledged important messages together in a welcome window. Proceed without saving a preference, or dismiss the displayed versions until a new or changed important notice is published.", ""]
  ,["2026-12-04",false,"Permanent chat room deletion","Administrators can permanently delete a managed chat room and its messages, rather than pause it. Deleted rooms disappear from assigned chats and unread counts. Pause remains available to retain history.", ""]
  ,["2026-12-04",false,"Important announcement reminders","When dismissing important login announcements, members may optionally show the same active notices again after 1, 2 or 5 days, or 1 week. The choice is saved to their account; new or updated important notices are never suppressed by it.", ""]
  ,["2026-12-04",false,"Mobile rank emblems","The mobile Rank Advancement buttons now show their matching Scout, Tenderfoot, Second Class, First Class, Star, Life and Eagle rank patches, with existing progress percentages retained.", ""]
  ,["2026-12-04",false,"Mobile Eagle Scout Workbook","The official Eagle Scout Workbook now opens directly in your mobile browser or PDF viewer rather than using the embedded preview. Desktop previews and other Trail to Eagle documents are unchanged.", ""]
  ,["2026-12-04",false,"Cleaner Posts feed","Posts now use a shared mobile and desktop feed with author initials, readable timestamps, clearer separators, a dedicated Comment action and a compact New post composer. Existing text-only communication and safeguarding controls remain in place.", ""]
  ,["2026-12-04",false,"Full-screen mobile chats","Open group chats now fill the space beneath the Basecamp header. Messages scroll independently, the composer stays at the bottom, and the normal bottom navigation returns when you leave Chats. Group safety instructions and participants are accessible in the conversation header.", ""]
  ,["2026-12-04",false,"Mobile chat room picker","Opening the Chats menu temporarily hides the Posts feed so you can focus on choosing a room. Close the menu or tap Posts to return to the feed without losing your draft.", ""]
  ,["2026-12-04",false,"Posts feed visual refresh","A richer theme-aware header, gold New post button, rounded individual post cards, consistent author accent colors, and a clearer comment footer give the feed more Basecamp character on mobile and desktop. Chat layout and communication controls remain unchanged.", ""]
  ,["2026-12-04",false,"Mobile Posts and Chats navigation","The Posts and Chats tabs now sit immediately beneath the Basecamp header. The redundant page heading has been removed from the mobile layout, while the Posts styling and full-screen chat remain intact.", ""]
  ,["2026-12-04",false,"Troop Committee Minutes","A placeholder for Troop Committee Minutes is now available under PLC & Leadership, in Troop Operations. No minutes or editing tools have been added yet.", ""]
  ,["2026-12-04",false,"Simpler mobile dashboard","The Patrols, Active Scouts and Adult Leaders count cards are hidden in the mobile dashboard. My Scout and My Trail use the full available width when shown, and the remaining content moves up without an empty row. Desktop troop counts are unchanged.", ""]
  ,["2026-12-04",false,"Floating New post button on mobile","The extra Posts heading has been removed from the mobile feed. Tap the round gold pencil button above the bottom navigation to create a post. It stays in place while scrolling and is hidden while composing or in Chats. Desktop posting and existing safeguards are unchanged.", ""]
  ,["2026-12-04",false,"Compact mobile Comment button","Mobile posts now have a smaller Comment action with a compact icon, label and count instead of a full-width button. Desktop posts and existing comment controls are unchanged.", ""]
  ,["2026-12-04",false,"Scout trailer loading screen","A fully packed Scout trailer replaces the plain access-check message on desktop and mobile. The progress bar advances with verification steps, and the unit name and logo come from Troop Settings. The screen starts during session restoration and remains visible for at least 1.2 seconds on successful access checks. Sign-in, approval and access requirements remain unchanged.", ""]
  ,["2026-12-04",false,"Mobile Leadership Reports layout","The report count is visually hidden, Refresh sits at the upper right, and Submit New Report is right-aligned on its own row. The title remains readable; desktop layout and report permissions are unchanged.", ""]
  ,["2026-12-05",false,"Trip Planner layout field removal","Administrators can remove optional fields and restore them from the Layout Editor, then publish the revised layout. Existing trip values remain saved; title, departure date, return date and planning status remain required.", ""]
  ,["2026-12-05",true,"Introducing BASE C.A.M.P.","Basecamp has a new Scout-inspired logo and identity: Connect • Advancement • Manage • Plan. The header, dashboard and Scout trailer loading screen reflect the updated branding, with the configured unit name retained.","cb5cbad1"]
  ,["2026-12-05",false,"Unit type and number","Troop Settings now lets administrators choose Pack, Troop, Crew or Ship and enter a compact numeric unit number. Basecamp assembles the public name automatically; existing membership, roles and data are unchanged.", ""]
  ,["2026-12-05",false,"Matching navigation color schemes","The left navigation background now follows your personal Color Scheme, including during previews. Selected items, icons, the Scoutbook Plus shortcut and navigation behavior are unchanged.", ""]
  ,["2026-12-05",false,"Manage Annual Calendar event types","Administrators can customize event type names, colors and filter availability under Admin → Annual Calendar, add categories and remove optional types without deleting events. Event editing now uses compact Save and Cancel buttons.", ""]
  ,["2026-12-05",false,"Mobile header logo alignment","The BASE C.A.M.P. logo and three-line troop menu sit side by side again in the mobile header. The desktop header and existing menu actions remain unchanged.",""]
  ,["2026-12-05",false,"Removed Open BAND shortcuts","Desktop and mobile no longer display Open BAND shortcuts on the dashboard, upcoming events, outing header, event details or welcome pages. Calendar synchronization, event details and Basecamp RSVP remain available.",""]
  ,["2026-12-05",false,"Completed BAND shortcut removal","Retired the saved BAND Quick Access tile and corrected mobile stylesheet precedence so old Open BAND buttons remain hidden. Other saved shortcuts, calendar synchronization and RSVP are preserved.",""]
  ,["2026-12-05",false,"Loading screen branding","The trailer loading screen now uses the current BASE C.A.M.P. logo, while retaining the existing trailer artwork, progress animation and configured unit name.",""]
  ,["2026-12-05",false,"Keep current chat verification","Editing a room keeps existing adult verification when it is still current. Administrators review expired or invalidated verification before relying on that adult for supervision.",""]
  ,["2026-12-05",false,"Light and dark appearance","Choose Light Mode, Dark Mode or System Default in My Settings. Your preference is saved to your account and follows you across devices.",""]
  ,["2026-12-05",false,"Trip Plans from Event Details","Use the View Trip Plan icon when an event has a linked plan you can access. The plan opens in a read-only view with an Edit Trip Plan option for authorized editors.",""]
  ,["2026-12-05",false,"Live Posts & Chats","Open conversations, the Posts feed and unread badges refresh while Basecamp is open. Reading on one device updates unread totals on your other open sessions.",""]
  ,["2026-12-05",false,"Search and select chat members","Administrators can search eligible members, filter by role and add several people in one edit. The picker identifies people who are already assigned.",""]
  ,["2026-12-05",false,"US federal holidays","The Annual Calendar calculates federal holidays and their observed dates for the selected year. Use the US Holidays source filter to show or hide them.",""]
  ,["2026-12-05",false,"Submitted by","Newly submitted leadership reports and attendance sheets show who submitted them. The original name stays on the record when an authorized member edits it.",""]
  ,["2026-12-05",false,"My Advancement section emblems","The mobile Rank Advancement and Merit Badges landing buttons now display the gold Be Prepared emblem and Citizenship in the Community badge. Individual rank patches, progress, Playbook and desktop navigation are unchanged.",""]
  ,["2026-12-05",false,"Simpler holiday filtering","Removed the duplicate Holiday event type from the Annual Calendar and Manage Event Types. US Holidays are controlled by their calendar source, retaining their orange color. Existing events, other event types and source settings are preserved.",""]
  ,["2026-12-05",false,"Simplified Administration","Administration is organized into six expandable groups on desktop and mobile. Calendar connections are under Annual Calendar; Scoutbook Advancement handles reports only. Trip Planner and resource document controls are grouped by purpose. Expanded groups are remembered on this device for each administrator.",""]
  ,["2026-12-05",false,"Cleaner Administration menu","Opening an Administration category now collapses the others on desktop and mobile. The active group is remembered on each device.",""]
  ,["2026-12-05",false,"Footer branding","The beta notice and footer now display the BASE C.A.M.P. name, including the configured unit name in the footer.",""]
  ,["2026-12-05",false,"Testing chat retired","The original built-in testing conversation has been retired. Only administrator-managed, assigned chat rooms remain. Troop posts, other chats and their unread counts are preserved.",""]
  ,["2026-12-05",false,"Edit or delete your posts and messages","A small three-dot menu at the lower right of posts, comments and chat messages lets the author or an administrator edit or delete them. Changes appear in open conversations, editing keeps your draft safe, and deletion asks for confirmation.",""]
  ,["2026-12-05",false,"Post menu placement","The three-dot Edit/Delete menu now sits at the bottom right of the post content, just above the Comment bar, on desktop and mobile.",""]
  ,["2026-12-05",false,"More compact chat messages","The three-dot menu now fits beside each chat message instead of adding a separate row, reducing extra height while keeping Edit and Delete easy to tap.",""]
  ,["2026-12-05",false,"Trip Planner beside Packing List","Linked trip plans now open from the Trip Planner button beside Packing List in Event Information. Authorized editors can also link an existing trip plan to an upcoming event without replacing its trip details.",""]
  ,["2026-12-05",false,"Reliable event trip links","Linked trip plans remain available when event information or a packing list is saved while the plan link is still loading.",""]
  ,["2026-12-05",false,"Edit calendar events where you click","In Annual Calendar edit mode, the event type selector and compact actions now open in a small window above the selected month. No jump to the top of the calendar; the window stays within the visible screen.", ""]
  ,["2026-12-05",false,"Readable text in Dark Mode","Dark Mode now keeps text, form fields, menus and message details readable across desktop and mobile, including Posts & Chats, Event Information and Trip Planner.",""]
  ,["2026-12-05",false,"Full-screen Meeting Plans and PLC Agendas","Expand an open plan or agenda to fill the screen on desktop or mobile. Exit full screen to return to the same document; printing and Open Original still work as before.",""]
  ,["2026-12-05",false,"Full-screen mobile Posts and Chats","Posts and Chats now use the full mobile reading area under the app header, with the two tabs always at the top. Posts fill the width without surrounding cards; messages scroll above the composer. The normal navigation returns when leaving communications.",""]
  ,["2026-12-06",false,"Persistent chat leader verification","Adult chat leader verification no longer expires automatically. Eligible verified leaders retain their verification until it is revoked or their eligibility changes. Previously expired verifications require a one-time review. Existing youth protection and room supervision safeguards remain in place.","9c99e9c5"]
  ,["2026-12-06",true,"Redesigned BASE C.A.M.P. sign-in","A new mountain-inspired sign-in screen offers a cleaner email-first experience, Google sign-in, account creation and mobile app instructions. Existing account access and approval rules are unchanged.","cba3995c"]
  ,["2026-12-06",false,"More compact desktop sign-in","The sign-in screen now fits more comfortably within typical desktop browser windows, keeping account creation and mobile app instructions visible without unnecessary scrolling. Mobile retains natural scrolling.","610036b8"]
  ,["2026-12-06",false,"Refreshed My Scout and My Scouting Trail","Rank progress stands out with larger headings and a wider progress bar. Merit badges, leadership reports and upcoming activities have distinct accents, clearer spacing and separate entries. Desktop uses a two-column layout and mobile stacks the sections. Existing advancement data, percentages and account permissions are unchanged.","31e64f67"]
  ,["2026-12-06",false,"Refined desktop sign-in layout","The sign-in screen has more breathing room, rounded corners, and shorter, centered sign-in buttons. Account creation, mobile app instructions, QR access, and help remain available. Existing sign-in and approval rules are unchanged.",""]
  ,["2026-12-06",false,"Rich text announcements","Announcement managers can format messages with bold, italic, underline, headings, lists and links. Formatting appears on the Dashboard and important login announcements; the scrolling ticker stays plain text. Existing announcements and access rules are preserved.",""]
  ,["2026-12-06",false,"Quartermaster inventory management","Organize identical gear in groups, track permanent equipment IDs, issue and return equipment, record repairs, inspect inventory, and review or print inventory history. Unverified starter suggestions remain separate from owned equipment.",""]
  ,["2026-12-06",false,"Clearer Quartermaster overview","Distinct equipment section headers, compact item links and improved spacing make checked-out equipment, overdue returns, repairs and missing equipment easier to distinguish in light and dark mode.",""]
  ,["2026-12-06",false,"Simpler mobile Quartermaster","Mobile now focuses on browsing inventory, checking equipment out, returning it and reporting problems. Select multiple items in a focused workflow; advanced inventory tools remain under More. Desktop inventory management and permissions are unchanged.",""]
  ,["2026-12-06",true,"Easier patrol navigation","Patrols can be expanded or collapsed, with a patrol overview for adult leaders and new Quick Access options. Existing patrol permissions continue to apply.",""]
  ,["2026-12-06",false,"Separate desktop and mobile appearance","Choose Light Mode, Dark Mode or System Default separately for desktop Basecamp and the mobile app in My Settings. Each preference is saved to your account without changing the other.",""]
  ,["2026-12-06",false,"Cleaner Annual Calendar links","Event names are displayed without underlines for a cleaner calendar. Select an event to open its details as before; administrator editing and personal filters are unchanged.","7fd2f7f2"]
  ,["2026-12-06",false,"Clearer Administration and patrol menus","Administration submenu links stand out more clearly from their category headings. Expanded patrols have separate accent rows that match your color scheme, with readable text, counts and selected states on desktop and mobile.","d733da97"]
  ,["2026-12-06",true,"Site Admin and Troop Admin roles","Administration now distinguishes Site Admin from Troop Admin. Site Admins can configure which unit administration tools Troop Admins may use. Troop Admin permissions are limited to the unit; Adult Leader, Parent/Guardian and Scout access remain separate.","46a45b65"]
  ,["2026-12-06",false,"Easier role assignments","Accounts & Members has a more compact role selector, clear descriptions of the available roles, and a Save action for reviewing changes before they take effect.","70cfcb78"]
  ,["2026-12-06",false,"Protected System Accounts","The permanent Site Admin is a system account, not a troop participant. It is excluded from troop counts, RSVP lists, equipment assignments and other member selections. Site Admins can review its account information under System Administration → System Accounts.","2419fb65"]
  ,["2026-12-07",false,"Advancement notes expand as you type","Rank and merit badge note boxes grow automatically as you add text, up to three times their original height, and shrink when text is removed. Longer notes scroll inside the box. Saved notes and read-only viewing are preserved.","e76d8d7d"]
  ,["2026-12-07",false,"Refined Roles & Permissions","The role reference and Troop Admin permission controls have a clearer, more compact layout with aligned checkboxes and improved readability on phones and desktops.","eb6d3036"]
  ,["2026-12-07",true,"Versioned Merit Badge Library","The Merit Badge Library brings current and historical requirements together in one shared reference, with 140 current badges and 228 historical editions at launch. Site Admins can review and apply available catalog updates under Administration → Advancement → Merit Badge Library. Existing workbook notes and official Scoutbook records are preserved.","a6f5debf"]
  ,["2026-12-07",true,"Leadership Permissions","Site Admins can manage access by leadership position and member role across Leadership Reports, PLC Agendas, PLC Minutes, Committee Minutes, Attendance, Quartermaster, Meeting Plans and announcement administration. Access follows current assignments and authorized family links, with appropriate read-only and management limits. Committee Minutes remains a placeholder, and troop-wide announcements remain available to authorized members.","0aa3a458"]
  ,["2026-12-07",false,"Simpler Leadership Permissions settings","Manage all 168 permission settings in a single grid under System Administration → Leadership Permissions. Save Changes applies the selected permissions immediately. Reset to Defaults restores the approved unit baseline for review before saving; Cancel discards unsaved edits. All dropdowns use the same colors.","7a5f6d4f"]
  ,["2026-12-07",true,"Complete merit badge partial workbooks","My Advancement now uses the matching Merit Badge Library edition to show the full requirement list for in-progress badges where an exact edition is available. Existing answers and notes are preserved. If a workbook cannot be safely matched, it remains available with a warning for review rather than silently switching editions or discarding work. Scoutbook continues to be the official advancement record.","457843c4"]
  ,["2026-12-08",false,"Dashboard announcements restored","Corrected an issue that prevented troop announcements from loading. Existing announcement access and expiration rules remain in place.","95428fcd"]
  ,["2026-12-08",false,"Consistent announcement formatting","Dashboard announcements now use consistent text sizing, spacing and alignment. Important notices remain highlighted, and intentional rich text formatting is preserved.","71bacde9"]
  ,["2026-12-08",false,"Merit Badge Library foundation for full descriptions","Added support for authorized full requirement descriptions matched to exact merit badge editions. Official wording has not been imported through this feature yet; existing Scout notes and advancement records are preserved.","04cbde7d"]
  ,["2026-12-08",true,"Event Chat","Open a supervised group discussion directly from Upcoming Events or Event Information. Approved active members can participate without separate invitations or RSVP requirements, using the troop's existing verified adult supervisors. Discussions include replies, reactions and unread counts, with existing safeguarding requirements retained.","527dd4ca"]
  ,["2026-12-08",false,"Annual Calendar shortcut and Back navigation","Upcoming Events now has a compact Annual Calendar shortcut. The calendar Back button returns you to the page you came from, including Upcoming Events, Dashboard or Troop Desk.","17fd47c2"]
  ,["2026-12-08",false,"Behind-the-scenes maintenance","Consolidated duplicate automated development checks and removed 478 obsolete frontend files from the current application repository. Active application files and existing access safeguards were retained.","b208468a"]
  ,["2026-12-08",false,"PLC Minutes loading fix","Resolved an issue that prevented PLC Minutes from opening under PLC & Leadership. Existing meeting minutes and access permissions are preserved.","9752745c"]
  ,["2026-12-09",false,"C.A.M.P.fire sign-in and loading screens","New campsite artwork greets you on sign-in. The loading screen frames the campsite in soft cream and shows your unit name and a green progress bar.",""]
  ,["2026-12-09",false,"C.A.M.P.fire on mobile","The mobile sign-in screen has portrait campsite artwork, and the campfire emblem now appears on the home-screen shortcut and browser tab.",""]
  ,["2026-12-09",false,"Simpler C.A.M.P.fire sign-in","The shared logo and tagline are centered above the existing sign-in options on desktop and mobile. The compact layout keeps the normal mobile sign-in choices on one screen, with email codes, password sign-in, Google, account approval and installation guidance unchanged.",""]
  ,["2026-12-10",false,"Original BASE C.A.M.P. branding restored","The original BASE C.A.M.P. logo, mountain sign-in artwork, trailer loading screen and app icons are back. The experimental C.A.M.P.fire logo and color scheme have been retired without changing accounts or other features.","b09eb339"]
  ,["2026-12-10",true,"PLC Minutes & Leadership Reports","A structured PLC workspace brings agenda items, autosaving notes, submitted leadership reports and participation together. Leadership roles have tailored reports, earned advancement is based on published Scoutbook dates, and administrators can configure report deadlines and in-app reminders. Approved records can use the private PDF archive when the troop account integration is configured.","d9dbc0ec"]
  ,["2026-12-10",false,"Simpler PLC Settings and meeting setup","PLC Settings now lives under Admin → Troop Management, with more compact report configuration and meeting selection. Agenda retrieval and retry handling have also been improved.","8f3520bc"]
  ,["2026-12-10",false,"Refined PLC Minutes layout and leadership navigation","A more compact minutes layout keeps report status, patrol discussion notes and meeting agenda items organized. Back controls now return to the preceding view throughout PLC & Leadership, including Quartermaster and Attendance.","bf1e986f"]
  ,["2026-12-10",false,"PLC attendance and meeting date correction","Enter the actual PLC meeting date when creating minutes. Authorized editors can correct the date on draft or returned minutes. Matching PLC attendance refreshes automatically and can also be refreshed manually, without losing notes.","bae4fe1d"]
  ,["2026-12-10",false,"Administrator PLC Minutes cleanup","Site administrators can delete an incorrect structured PLC minutes record from PLC Settings after confirming its meeting date. Original agendas, attendance and unrelated meetings are preserved; previously archived Drive PDFs must be reviewed separately.","82a234f5"]
  ,["2026-12-10",true,"Denim & Linen color scheme","PLC Minutes has a warm linen background, denim section headers and clearer separation between reports and notes. Denim & Linen is also available as a personal color scheme in My Settings. Existing preferences and light/dark settings remain intact.","b729cf79"]
  ,["2026-12-10",false,"More adult leaders can prepare PLC Minutes","Verified Assistant Scoutmasters and the Treasurer can create, edit and submit their own draft minutes when permitted. SPL approval and existing shared-edit and review permissions remain in place.","c88d02de"]
  ,["2026-12-10",true,"Automatic PLC participation and Quartermaster data","Patrol Leaders, SPL, ASPL and Quartermaster report sections now offer View Data even before a report is submitted. Complete saved attendance sheets count automatically. Cancelled sheets are excluded, and incomplete sheets require explicit verification of eligibility. Submitted responses and discussion notes remain separate. Newly approved minutes preserve the automatic data, including when reports are missing. The existing PDF archive template does not yet display all of this additional data.","01ce7604"]
  ,["2026-12-10",true,"Dashboard Leaderboard","The dashboard now includes a Leaderboard for Logins, Troop Meetings and Troop Activities. Choose Week, Month or a starting date (Since) to view standings through today. Logins can optionally include adults; attendance boards can show individual Scout counts or patrol participation rates. Login history may be incomplete for earlier periods.","04046396"]
  ,["2026-12-10",false,"Leaderboard racetrack and mobile layout","The compact dashboard card shows the three leaderboard categories on a horizontal racetrack. Refined desktop and mobile layouts keep the category markers readable and provide one-tap access to the standings.","cbc9733f"]
  ,["2026-12-11",false,"Improved desktop Leaderboard placement","The Leaderboard opens higher on desktop, making the standings easier to view. Mobile placement, date filters and rankings are unchanged.","27ce1972"]
  ,["2026-12-11",true,"Denim & Linen becomes the default look","The default color scheme now uses Denim & Linen across desktop and mobile, including navigation, cards and sign-in controls. Explicitly saved personal color choices and separate light and dark mode preferences are preserved.","b47929c7"]
  ,["2026-12-11",false,"Denim with Linen button colors","A matching Denim with Linen button palette is now available in My Settings and is the default when no button color preference is saved. Existing saved choices remain available.","fec0bae1"]
  ,["2026-12-11",true,"Expanded Resource Management and custom sections","Saved resource links now appear in My Advancement → Playbook on desktop and mobile. Administrators can also place links in Troop Desk → Camping Gear, Trail to Eagle or Troop Services. Under Administration → Resource Management → Manage Sections, administrators can add and remove custom sections under My Advancement and Troop Desk. Built-in sections are protected, and custom sections must be empty before removal. Existing resources and access permissions are preserved.","908b0392"]
  ,["2026-12-11",true,"Resource Management and interactive event packing lists","Resource Management now groups Advancement, Troop Desk, New Scouts & Parents, Packing Lists, and PLC & Leadership. Administrators can organize sections and cards, choose their audiences, and create reusable checklists. Leaders can attach independent packing-list copies to an event. Scouts and linked parents share the Scout's event checkmarks, while adults maintain their own. Event checkmarks reset at the end of the final event day (Eastern time). Existing Google resources remain available according to permissions.","40560648"]
  ,["2026-12-11",true,"Adult Leader Position Permissions","Site administrators can configure access by adult troop and committee position in Administration → Roles & Permissions. The grid covers structured PLC Minutes, PLC Agendas, Committee Minutes, Meeting Plans, monthly Leadership Reports and Attendance. Existing account permissions, Scout assignments and verified family access remain in force. Reset restores existing behavior.","73fcce92"]
  ,["2026-12-11",false,"Quartermaster and announcement position permissions","The adult position grid now includes equipment inventory and announcement administration. Authorized editors can handle inventory operations or publish and update announcements; Manage adds the corresponding administrative actions. View-only inventory access protects private checkout and repair details. Active troop announcements remain available to members. Events and Advancement are not yet configurable.","b4aeffa4"]
  ,["2026-12-11",true,"Events and Advancement position permissions","The adult position grid now covers all ten feature columns. Staff event management can be restricted without changing ordinary calendar access, personal RSVPs or packing checkmarks. Advancement review and existing Scoutbook administrator access can be restricted separately; Scouts and linked parents keep their own workbook rights. Trip Planner, supervised event chat and source integrations keep their separate controls.","1c7bb4c7"]
  ,["2026-12-11",true,"Adult Leader Position Permissions — final review","Find positions by name or filter the ten-column grid by feature without losing pending edits. Recover safely after an uncertain save. Attendance administration respects effective Manage access. Site Admin approval is required for changes to administrator positions and access; ordinary delegated member management and verified family access remain available.","aedd2853"]
  ,["2026-12-11",true,"System Health — Capacity","Site and Troop Admins can view project database and file storage measurements, feature-level consumption, and 30-day, 90-day or one-year daily history. Capacity warnings appear on the profile button only when attention is needed. Site Admins may adjust warning thresholds. No automated operational-data cleanup or paid monitoring is enabled.","ecb4e40d"]
  ,["2026-12-12",true,"Learning Center","Open Learning Center from your profile menu for role-based learning paths, planned tours and a sample Scout event practice. Available practice progress is stored in this browser for your account. Additional interactive tours will be added separately.","learning-center-v1"]
  ,["2026-12-12",false,"Simplified Troop Settings","The troop type is fixed to Troop. Authorized administrators can change the troop number without selecting a unit type. Existing troop membership, permissions and integrations are unchanged.","troop-only-settings"]
  ,["2026-12-12",false,"Simplified welcome pages","The old troop emblem has been removed from Welcome and First Campout so the introductory text uses the full available width. The BASE C.A.M.P. logo and patrol patches are unchanged.","retire-legacy-troop-emblem"]
  ,["2026-12-12",false,"Readable print layouts","Annual Calendar uses larger dates and event text with more than one sheet when needed. Shopping lists, menus, duty rosters and other Basecamp print views use the printable page width rather than the screen layout. Packing lists retain readable type across pages; wide inventory reports use landscape Letter. Existing access rules are unchanged.","readable-print-layout"]
  ,["2026-12-12",false,"One-page Annual Calendar","The Annual Calendar fits all twelve months and selected events onto one portrait Letter sheet, using the full printable area. Exceptionally crowded calendars warn before using smaller type. Shopping lists and all other improved print layouts remain unchanged.","annual-one-page-fit"]
  ,["2026-12-12",false,"One-page mobile calendar PDF","On phones and tablets, Annual Calendar Print view / PDF creates a finished single-page Letter PDF rather than allowing the mobile browser to split the calendar. Open the downloaded PDF and choose Print. Calendar access, filters and other print views remain unchanged.","annual-native-pdf"]
  ,["2026-12-13",false,"Compact troop posts","Each post now has a separated card with a bold first line and a two-line text preview. Tap the post to read its full message and comments, then return to the list. Posts still use one text field and the existing access rules.","compact-post-previews"]
  ,["2026-12-13",false,"Unread counts match your colors","The Posts and Chats unread counters now use your selected color scheme on desktop and mobile, including individual chat rooms. Counts and permissions work as before.","theme-aware-unread-colors"]
  ,["2026-12-13",false,"Unread posts stay visible","Unread posts have a subtle dot and card tint in your selected colors. Opening one post clears only that post for your account, without marking other posts or chats as read.","individual-post-read-receipts"],
  ["2026-12-13",true,"Simpler sign-in screen","Google sign-in is now above the email sign-in options. Choose Password or Passwordless (Email Code) directly, and find account creation separately. Email codes remain the default; account approval and security requirements are unchanged.","login-method-selector"],
  ["2026-12-13",true,"Flexible document resources","Administrators can organize direct document links and private file uploads in existing resource sections when document storage is available. Existing troop resources stay in place. Connected Google Drive folder listings remain optional and require a separately verified connection.","resource-document-sources"],
  ["2026-12-14",false,"Events & Calendars","Calendar Sources is now the first option under Events & Calendars, bringing together Google Calendar, connected calendars, additional subscriptions and historical retention. Annual Calendar retains event type, color and filter settings. The separate Integrations tab has been removed, and calendar controls are more compact. Existing connections and settings are preserved.","calendar-sources-first-selection"],
  ["2026-12-14",false,"Navigation & Resources","The layout editor now starts on Dashboard. Authorized administrators can add and organize Nav Items, Sections and Buttons, preview layouts and control optional tool visibility. Built-in tools have clearer rows for visibility and settings, with separate layout and visibility saving. Patrol Roster appears beside Menu Planning as a protected tool. Pictures & Albums includes album, category and upload management in one view; it and New Scouts & Parents have compact visibility controls in their headers.","administration-clear-tool-rows"],
  ["2026-12-14",true,"Redesigned Administration","Administration brings existing management tools together in six organized tabs and opens to the Unit & Members overview. Improved spacing, contrast, selected-item indicators, smaller buttons and cleaner Add/Edit dialogs make settings easier to navigate in light and dark mode. Checkboxes are aligned with their labels, and mobile controls retain touch-friendly sizing. Existing access permissions, saved settings and troop resources are preserved.","administration-prototype-v6"],
  ["2026-12-14",false,"Production System Health and warning trail","System Health now brings together an Overview, Supabase, GitHub, Cloudflare production hosting and Brevo email usage and delivery. Follow profile and Administration indicators to the specific affected provider and reading; overdue measurements are distinct from confirmed problems. Provider aggregates are stored privately, collection follows verified production publication, and Refresh reloads the latest collected readings. Cloudflare distinguishes relevant Pages and CDN/Cache health from provider-wide advisories; Brevo monitoring identifies missing credentials and denied API access. Authorized administrators can temporarily snooze individually verified, unrelated Cloudflare minor or maintenance advisories for the whole troop, view the shared history and unsnooze them. Critical, actual service, deployment, capacity and missing or stale warnings remain active.","system-health-warning-trail"],
  ["2026-12-14",false,"Easier button destinations","Administrators can search saved destinations, link original interactive checklists and imported packing lists, and create a checklist or written resource while editing a button. New resource drafts are saved together with the layout. Document uploads continue to use the private resource editor, and original access permissions still apply.","administration-button-destinations"],
  ["2026-12-14",false,"Expandable troop navigation","Administrators can choose whether custom sections and buttons appear on their page, in expandable left navigation, or in both locations. Existing layouts retain their page-only defaults, and permissions continue to apply.","administration-expandable-navigation"],
  ["2026-12-14",false,"Packing Lists directory","Packing Lists now opens to a grouped directory like Troop Desk and PLC & Leadership. Published packing lists and saved custom sections are available from the same page, while the original checklist reader remains available.","packing-directory"],
  ["2026-12-14",true,"Customize more pages in Administration","Administrators can add sections to existing pages and place buttons alongside built-in tools. Built-in and custom sections use the same destination picker, with placement and audience controls.","administration-page-extensions"],
  ["2026-12-14",true,"BASE C.A.M.P. at troop120b.org","BASE C.A.M.P. has a dedicated web address at troop120b.org, hosted on Cloudflare Pages. Members continue to sign in with their approved accounts.","production-cloudflare-domain"],
  ["2026-12-14",false,"More event packing list choices","Leaders can choose from existing Google packing lists and native interactive checklists in Upcoming Events. Selecting a reusable interactive list creates an independent event copy without changing the original.","PR #269"],
  ["2026-12-15",false,"More compact resource buttons","Resource buttons take up less room on desktop and use coordinated colors by section. Mobile controls retain touch-friendly sizing.","PR #271"],
  ["2026-12-15",false,"Meal plans in Upcoming Events","Open a saved patrol meal plan, duty roster and shopping list directly from an event. When more than one authorized patrol plan is available, choose the patrol first.","PR #272"],
  [
    "2026-12-15",
    true,
    "Event Trip Details",
    "Create Trip Details in Upcoming Events to share one trip document with the troop. Leaders can select contacts and drivers, use the troop’s published layout and travel defaults, and review completed trips in Troop Desk.",
    "PR #273"
  ],
  ["2026-12-15",false,"Clearer Trip Details and printing","Trip Details now opens in a readable view with a separate Edit action. Unfilled fields are omitted from the reading and print views, and event times display in Eastern time.","PR #274"],
  ["2026-12-15",false,"Compact event actions and Trip Details visibility","Upcoming Events uses smaller patrol and trip buttons. Event-linked meal plans return to Upcoming Events. Authorized editors can prepare Trip Details privately, then check Show Trip Details to share the document with the troop.","event-trip-details-polish"],
  ["2026-12-15",true,"Google documents inside BASE C.A.M.P.","Google Document and Google Drive Folder buttons in Administration Pages now open an internal read-only viewer. Connected folders list their documents without leaving the site, and Back returns to the originating section. Original Google sharing permissions and existing button audiences still apply.","google-destination-viewer"],
  ["2026-12-15",false,"More Google Drive file types","Open supported Google Docs, Sheets, Slides, Forms and Drive files from the BASE C.A.M.P. resource viewer. The preview uses the main content area, with a familiar Back button and available original-file or print actions. Google sharing permissions still apply.","PR #276–279"],
  ["2026-12-15",true,"Improved Administration workspace","Seven organized Administration tabs include a restored Integrations tab. Search for pages, distinguish built-in and custom sections, and use clearer button destination choices, save status and error recovery. The shared layouts are more consistent on desktop and mobile, including light and dark modes.","PR #281–286"],
  ["2026-12-15",false,"Custom buttons fit existing pages","Custom buttons in built-in sections, including PLC & Leadership, now sit alongside the existing buttons and wrap naturally on smaller screens. They stay in place when layouts refresh.","PR #287"],
  ["2026-12-16",true,"Adults can update their own Trip Details information","Adults can manage their contact information, driving details and certifications in My Profile. The editable contact email can differ from the sign-in email. Existing sharing choices determine what can appear in Trip Details.","PR #288–292"],
  ["2026-12-16",false,"Google Drive connection status","Authorized administrators can check the unit's Google Drive connection under Administration → Integrations and see clearer feedback if a connected folder cannot be opened.","PR #293"],
  ["2026-12-16",true,"Browse Google Drive folders inside BASE C.A.M.P.","Connected folder buttons now show subfolders alongside supported documents. Open a subfolder or document, then use Back to return to its parent folder or the originating page without leaving BASE C.A.M.P. Existing access and sharing permissions still apply.","PR #294"],
  ["2026-12-16",false,"More reliable application updates","BASE C.A.M.P. checks for new releases while open and offers a refresh so members can receive updated features without losing unsaved work.","fa308e9"],
  ["2026-12-16",false,"Simpler custom button settings","The Add/Edit Button dialog puts the main choices first and groups optional placement and audience controls under Advanced Settings.","0c16901"],
  ["2026-12-16",true,"Searchable Structured Documents","Written resources can open in the shared document reader with search, highlighting, automatic clickable contents when headings are recognized, and Back and Print actions.","69d056c"],
  ["2026-12-16",true,"Configurable Dashboard document cards","Administrators can assign existing compatible resources to Meeting Plans, PLC Agenda and PLC Minutes without changing the Dashboard layout or Scoutbook Reports.","e66fc80"],
  ["2026-12-17",false,"More Dashboard resource choices","Dashboard document cards can open configured Structured Document buttons and connected Google Drive folders, subject to existing access permissions.","6f1ea3c"],
  ["2026-12-17",true,"Rich Google Docs in Structured Documents","Configured Google Docs can display headings, images, tables, lists and links in the searchable reader. Longer documents, including the troop bylaws, are supported.","32f44a5"],
  ["2026-12-17",false,"Easier custom button creation","Simplified destination and source choices, inline written content, single-file uploads and clearer saving make button editing easier.","4826a08"],
  ["2026-12-17",false,"Cleaner Navigation & Resources","Choose a navigation item before its settings appear. Clearer section headings, contrast and compact Quick Links make administration easier on desktop and mobile.","ab308f5"],
  ["2026-12-17",false,"Venmo settings location","Venmo settings are now under Administration, Unit & Members, after Color Scheme.","4cfb8f4"],
  ["2026-12-17",false,"Photo and album settings","Album category checkboxes align with their labels, and Photo & Album Settings is available in Administration Quick Links.","eef6106"],
  ["2026-12-18",false,"More relevant hosting health","System Health now focuses hosting alerts on services that can affect BASE C.A.M.P. and distinguishes confirmed production impact from provider-wide advisories.","PR #314"],
  ["2026-12-20",false,"Password-first sign-in and mobile onboarding","Email sign-in now starts with Password while Google and email codes remain available. Phones open the mobile view, and members can use a QR code or copyable link to open the current mobile experience.","PR #315"],
  ["2026-12-20",true,"Advancement Planning","Authorized leaders can open Advancement Planning under PLC & Leadership to find outstanding Scout through First Class requirements from the latest Scoutbook advancement import. Filter by patrol, Scout, rank or official category; review needs by requirement or Scout; and print all filtered requirements or a selected instruction plan.","PR #316–319"],
  ["2026-12-20",false,"Clearer update prompts","The update notice buttons are shorter and their labels are centered, making the choices easier to scan.","PR #321"],
  ["2026-12-21",false,"Refined Administration page layout","Navigation & Resources uses clearer page headings, grouped cards, compact controls and improved spacing and contrast in light and dark modes, with the same responsive behavior and existing settings.","PR #322–323"],
  ["2026-12-21",false,"Next Event","The dashboard highlights the earliest upcoming event enabled for the header. Routine troop, PLC, parent and committee meetings start hidden; event editors can change the setting in Event Details.","PR #324"],
  ["2026-12-21",false,"Easier Event Details editing","While editing an event, Save Changes and Cancel are beside Event Chat at the top of Event Details. Edit returns to its original spot when editing ends.","PR #325"],
  ["2026-12-21",false,"Leaderboard with rolling periods","The Leaderboard defaults to Troop Activities over the last 12 months and offers continuous rolling periods, calendar-month views and Lifetime. Scout counts and patrol participation rates are shown together; login patrols show average logins per Scout.","PR #327"],
  ["2026-12-22",false,"Upcoming Events meeting filters","Use the independent PLC & Parent Meetings and Troop Meetings checkboxes to include routine meetings in Upcoming Events. Both start unchecked each time the page opens.","upcoming-events-filters"],
  ["2026-12-22",true,"Configurable Dashboard resource cards","Administrators can show up to four configured buttons on the Dashboard and order them independently of navigation. Cards resize to fill the available space, use the button title, icon and destination, and follow its existing access rules. Scoutbook Reports remains on the Dashboard.","dashboard-cards"],
  ["2026-12-22",true,"Newest file on Dashboard cards","Google Drive folder cards can show the newest supported file by creation date and open it in BASE C.A.M.P. Choose whether to include subfolders and exclude folders from the lookup. Names and file links refresh while the Dashboard is open; each card keeps its own settings and original navigation destination.","dashboard-newest-file"],
  ["2026-12-22",false,"Simpler Structured Document contents","The table of contents now lists main sections only. Subsections remain readable and searchable in the document.","1d0b1c8"],
  ["2026-12-22",false,"Clearer Dashboard rank names","Current and next rank names are emphasized on Scout advancement cards, making progress easier to scan.","PR #334"],
  ["2026-12-22",true,"Visual Navigation & Resources editor","Administrators can organize pages, sections and resource buttons in one visual editor, with clearer editing and saving controls.","PR #337-338"],
  ["2026-12-23",true,"Secure Google Drive setup","Administrators can configure and verify the troop Google Drive connection from Integrations using the built-in setup guide. Credentials are stored securely, and existing supported connections remain compatible.","PR #339-341"],
  ["2026-12-23",true,"Simpler My Settings and troop-wide navigation","Members retain their own Light/Dark Mode while the troop shares one administrator-controlled Color Scheme and standard button styling. Administrators can drag navigation items into order under Navigation & Resources, Nav Items. Personal navigation and color choices have been retired; section and resource button ordering remain unchanged.","PR #342"],
  ["2026-12-23",true,"Full-screen document reading and Google Docs previews","Open authorized Google Docs inside BASE C.A.M.P. as readable PDF previews. Shared document viewers offer Full Screen, with print and original-document actions where supported.","PR #344?345"],
  ["2026-12-24",false,"More reliable Dashboard cards and document links","Configured Dashboard cards now appear when their permissions and navigation settings are ready, without requiring a reload. Newest-file cards also open supported documents in nested Google Drive folders.","PR #347?349"],
  ["2026-12-24",false,"Eagles Nest administration restored","Authorized administrators can once again add, edit and remove Eagle Scout honor roll entries under Administration ? Unit & Members.","PR #351"],
  ["2026-12-25",true,"Merit badge workbooks and study aids","Scouts can record notes in individual requirement boxes with concise study prompts for matching editions, review completed requirements when needed, and follow a direct link to official requirements. Existing notes are preserved, Scoutbook remains authoritative, and administrators can review catalog updates.","PR #350, #352"],
  ["2026-12-25",true,"Faster sign-in and browser navigation","The Dashboard can load essential information sooner, with other card data loading independently. Browser Back and Forward now work across supported application pages while retaining permission checks and unsaved-work protections.","PR #353"],
  ["2026-12-25",true,"Subscribe to the troop calendar","Approved members can use the calendar-plus menu in Upcoming Events to subscribe to their troop's Scoutbook calendar in Google Calendar, Apple Calendar or Microsoft Outlook, or copy the subscription link. Updates follow the calendar provider's refresh schedule.","PR #354"],
  ["2026-12-25",false,"Improved mobile Google Docs previews","Authorized Google Docs PDF previews now render inside BASE C.A.M.P. on phones and tablets, with Full Screen and original-document actions still available.","PR #356"],
  ["2026-12-25",true,"A cleaner look for troop resource pages","PLC & Leadership, Troop Desk, Packing Lists and custom navigation pages now use clearer section headings and compact, label-sized resource buttons. Custom pages also use consistent sidebar styling without duplicate profile menu entries.","PR #355, #357?358"],
  ["2026-12-26",false,"Troop-wide section colors","Administrators can choose a shared section background under Administration ? Unit & Members ? Colors. Resource pages use consistent section spacing, while the Dashboard keeps its existing appearance.","PR #359?360, #362"],
  ["2026-12-26",true,"Packing Lists moves to Troop Desk","Find Packing Lists under Troop Desk, with current interactive checklists and configured Google Docs resources retained. Authorized leaders can assign Google Docs packing lists to events, and obsolete legacy packing sections have been retired.","PR #363?364"],
  ["2026-12-26",false,"More reliable leadership navigation","Returning to PLC & Leadership from a tool restores the configured resource buttons without duplicates, while keeping access permissions intact.","PR #367"],
  ["2026-12-27",true,"Unified Roles & Permissions","Site Administrators can review account roles, Scout positions and adult positions by role, position or feature. One Save Changes action coordinates pending edits, and the member preview explains scoped access using saved assignments and permissions.","roles-permissions-redesign"],
  ["2026-12-27",true,"Historian workspace and Google feature folders","Historian under PLC & Leadership provides an archive for troop history, with event details, attendance, tags, album links and draft or published records. Administrators can configure feature folders in Google Integrations. Creating and editing native history documents requires suitable access and a verified compatible Google Shared Drive folder; ordinary My Drive folders do not support this workflow.","PR #370?372"],
  ["2026-12-27",true,"Adult attendance","Authorized attendance editors can optionally record adults alongside Scouts; existing records without adult attendance remain unchanged.","PR #372"],
  ["2026-12-28",true,"Improved Scout and adult attendance","Separate compact rosters, live totals, attendance history and printing make attendance easier to review. Unmarked members in the editable roster are saved as absent; adult attendance remains optional.","attendance-improvements"],
  ["2026-12-28",true,"Attendance roster updates and guests","Newly added troop members now appear when authorized editors reopen attendance, without changing saved statuses. Guests can be recorded without accounts, with live totals, printing and a second Save Attendance button.","attendance-roster-guests"],
  ["2026-12-28",false,"Inactive adult membership","Administrators can review inactive adults separately, deactivate or reactivate adult unit membership, and restore eligible saved roles and adult positions. Account links, Scout relationships and historical records stay with the unit membership.","inactive-adults"],
  ["2026-12-28",false,"Posts & Chats unread activity","Unread counts now include each new comment and chat message. Opening a post or conversation clears its current unread activity while leaving other posts and chats unread.","post-chat-activity-unread"],
  ["2026-12-28",false,"Consistent compact buttons","Packing Lists now use the same compact oval destinations as PLC & Leadership and Troop Desk. Back controls have a consistent arrow and Back label without changing their destinations.","compact-back-buttons"],
  ["2026-12-29",false,"Alternating month colors restored","Upcoming Events date badges alternate blue and green by calendar month again, including in dark mode, so month boundaries are easier to spot.","upcoming-month-date-colors"],
  ["2026-12-29",false,"Event Chat alongside event details","Join the discussion directly on an event page. Unread counts appear beside event titles and in Upcoming Events navigation.","inline-event-chat"] ,
  ["2026-12-29",false,"Welcome for every troop","New Scouts & Parents now uses the unit’s configured troop number and location, universal communication guidance and national Scouting resources. Administrators can save their troop’s city and state in Troop Settings.","universal-welcome"] ,
  ["2026-12-29",false,"Search the Learning Center","Open the Learning Center from your profile to find setup steps, user guides, answers to common questions and a way to report problems. Search across topics or expand a guide to full screen.","learning-library"],
  ["2026-12-29",false,"Sites & Resources in My Advancement","Troops can rename, hide and manage the third My Advancement tab in Navigation & Resources. The old built-in Playbook links have been removed; configured resources remain available.","advancement-sites-resources"],
  ["2026-12-30",false,"More reliable sign-in","Supported desktop browsers can share a temporary session across open tabs, synchronize sign-out, and recover from connection interruptions without restarting routine work. The mobile stay-signed-in choice and account access rules are unchanged.","session-lifecycle"],
  ["2026-12-30",false,"Faster Dashboard navigation","Previously loaded Dashboard cards stay visible when returning from another page. Fresh information is reused, older information refreshes in the background, and the refresh control requests immediate updates. Access checks still apply.","dashboard-session-cache"],
  ["2026-12-30",false,"Remember your place","Return to previously visited pages with supported tabs, selections, filters and scroll positions remembered during the signed-in browser session. Unsaved-work protections and access checks remain unchanged.","session-page-state"],
  ["2026-12-30",false,"Faster page revisits","Calendar snapshots, authorized patrol counts, advancement overviews and guide content reuse recent reads in memory. Current access checks and editable records remain protected.","application-page-cache"],
  ["2026-12-30",false,"More reliable page returns","Refreshing returns to a supported authorized page; switching apps or temporarily losing connectivity no longer needlessly rebuilds the workspace. Private record details and unsaved edits are not persisted across refreshes.","navigation-resume"],
  ["2026-12-30",false,"Google Docs reading options","Read supported Google Docs in Document View or switch to PDF View for the original page layout. Print and Download use the PDF.","google-docs-reader"],
  ["2026-12-31",false,"Responsive resource pages","Troop Desk, PLC & Leadership, Packing Lists and custom pages now use wrapping, softly colored sections with full-width resource buttons. Navigation & Resources mirrors the new layout while retaining the existing editing controls.","responsive-resource-layout"],
  ["2026-12-31",false,"Legacy resource shortcuts retired","The old default Meeting Plans, Troop Committee Minutes, Camping Gear and Electronic Use Policy buttons have been retired. Unit-configured replacements, existing Dashboard assignments and underlying resources remain available.","retire-legacy-native-buttons"],
  ["2026-12-31",false,"Consistent print and download icons","Print and Download actions now use compact, familiar icons with descriptive tooltips throughout BASE C.A.M.P.","output-icons-1"],
  ["2026-12-31",false,"Integrated PDF reading","Google Docs now open in a seamless PDF view that preserves the original layout. HTML remains optional. Unit administrators can enable a sticky toolbar with page navigation, zoom and fit options.","integrated-pdf-viewer"],
  ["2026-12-31",false,"Refreshed Event Chat","Event discussions have a softer header, member initials, rounded messages, and compact post and like icons. The composer stays at the top with newest messages first.","modern-event-chat-1"],
  ["2026-12-31",false,"Simpler Google Drive folders","Browse compact expandable Google Drive folders below resource buttons, with newer documents first. Back returns to the expanded folder after reading a document. Packing Lists is unchanged.","drive-folder-browser"],
  ["2026-12-31",false,"Mobile document full screen","Full screen document readers now fill the available mobile display with less surrounding space while retaining print, download, scrolling and zoom. Packing Lists is unchanged.","mobile-fullscreen-2"],
  ["2026-12-31",false,"Dedicated Drive document pages","Open a file on its own page, expand the reader with compact controls, then return to the same folder. Mobile full screen stays inside the app.","drive-reader-page"],
  ["2026-12-31",false,"Troop History and Trip Planner","The Historian’s archive is now Troop History. Find Trip Planner under PLC & Leadership → Program Planning by default; existing administrator-configured locations are retained.","troop-history-navigation-1"],
  ["2026-12-31",false,"Troop History saves","History entries can now be saved for retained Annual Calendar events. Clearer save messages protect unsaved editor content.","historian-calendar-validation-1"],
  ["2027-01-01",false,"My Advancement","Open a rank workbook directly from your progress row, check outstanding merit badge requirements and review attendance by activity type. Print or download your Scout portfolio for a conference.","scout-portfolio-1"],
  ["2027-01-01",false,"Advancement overview refinements","Rank progress tiles and report buttons are easier to scan. Your existing account photo appears on your own overview when available; initials remain the fallback.","scout-portfolio-2"],
  ["2027-01-01",false,"Patrol attendance reports","Patrol members and linked parents can see their patrol’s meeting and activity attendance, sort Scouts and print reports. Recorded attendance now counts eligible unmarked Scouts as absent consistently across reports and the Leaderboard.","patrol-attendance-1"],
  ["2027-01-01",false,"Patrol attendance details","Select an event in the patrol meeting or activity report to see its historical attended and absent Scouts. Sort events, filter activity types and return to your previous selections.","patrol-attendance-2"],
  ["2027-01-01",false,"Attendance eligibility and member join dates","Member details show verified BSA IDs and join dates from Scoutbook. Administrators can override a troop join date; attendance excludes earlier events and patrol summaries show clear percentages.","member-join-dates-1"],
  ["2027-01-01",false,"Patrol resources and icons","Patrol pages use consistent operation icons and administrators can add Sites & Resources buttons for all patrols or selected patrols.","patrol-resources"]
];
window.createBasecampWhatsNew=function({el,icon,canOpen,closeAccount}){
  const dialog=el("whats-new-dialog"),list=el("whats-new-history"),planned=el("whats-next"),plannedToggle=el("whats-next-toggle");
  let returnFocus=null;
  const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  function render(){
    const groups=new Map();
    for(const row of basecampReleaseHistory.slice().reverse()){
      if(!groups.has(row[0]))groups.set(row[0],[]);
      groups.get(row[0]).push(row);
    }
    list.replaceChildren();
    for(const [date,rows] of groups){
      const section=node("section","whats-new-day"),heading=node("h3","whats-new-date");
      const time=node("time","",new Intl.DateTimeFormat("en-US",{month:"long",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(date+"T00:00:00Z")));
      time.dateTime=date;heading.append(time);section.append(heading);
      const timeline=node("ol","whats-new-timeline");
      for(const [,milestone,title,description] of rows){
        const row=node("li",milestone?"whats-new-entry whats-new-milestone":"whats-new-entry");
        const marker=node("span","whats-new-marker");marker.setAttribute("aria-hidden","true");
        if(milestone)marker.append(icon("award"));
        const content=node("div","whats-new-entry-content");
        if(milestone)content.append(node("span","whats-new-milestone-label","Milestone"));
        content.append(node("h4","",title),node("p","",description));row.append(marker,content);timeline.append(row);
      }
      section.append(timeline);list.append(section);
    }
  }
  function open(fromMenu=false){
    if(!canOpen()||dialog.open)return;
    returnFocus=fromMenu==="header"?el("header-whats-new"):fromMenu?el("account-toggle"):el("profile-whats-new");
    closeAccount();planned.open=false;render();dialog.showModal();el("whats-new-body").scrollTop=0;el("whats-new-close").focus();
  }
  function addMenu(){
    if(!canOpen())return;
    const nav=el("account-navigation");
    if(nav.querySelector("#account-whats-new"))return;
    const button=node("button","");button.id="account-whats-new";button.type="button";button.append(icon("list"),node("span","","What's New"));
    button.addEventListener("click",()=>open(true));
    const profile=nav.querySelector('button[data-panel="profile-panel"]');
    nav.insertBefore(button,profile?profile.nextSibling:null);
    el("profile-whats-new").hidden=false;
    el("header-whats-new").hidden=false;
  }
  function reset(){
    returnFocus=null;planned.open=false;el("profile-whats-new").hidden=true;el("header-whats-new").hidden=true;if(dialog.open)dialog.close();list.replaceChildren();
  }
  for(const id of ["whats-new-close","whats-new-done"])el(id).addEventListener("click",()=>dialog.close());
  el("profile-whats-new").addEventListener("click",()=>open());
  el("header-whats-new").addEventListener("click",()=>open("header"));
  dialog.addEventListener("click",event=>{if(planned.open&&!planned.contains(event.target))planned.open=false;});
  dialog.addEventListener("keydown",event=>{if(planned.open&&event.key==="Escape"){event.preventDefault();event.stopPropagation();planned.open=false;plannedToggle.focus();}});
  dialog.addEventListener("close",()=>{planned.open=false;const target=returnFocus;returnFocus=null;if(target?.isConnected&&!target.hidden)target.focus();});
  return {addMenu,reset};
};

