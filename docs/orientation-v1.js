"use strict";
// Adapted from the supplied ten-slide Troop Parent Orientation Vol. 4 presentation.
const orientationSlides = [
  {
    "type": "cover",
    "title": "WELCOME TO OUR TROOP",
    "subtitle": "Parent Orientation",
    "note": "Character  •  Citizenship  •  Leadership  •  Fitness"
  },
  {
    "type": "cards",
    "eyebrow": "WHY SCOUTING?",
    "title": "The Four Aims of Scouting",
    "intro": "Every activity, badge, and campout serves one of these goals — the reasons the program exists.",
    "items": [
      [
        "Character Development",
        "Scouts measure themselves against the Scout Oath and Law and continually try to improve."
      ],
      [
        "Citizenship Training",
        "Scouts learn responsibility to community through service and the Patrol Method."
      ],
      [
        "Leadership",
        "Every Scout gets repeated chances to lead, both in the patrol and the troop."
      ],
      [
        "Mental & Physical Fitness",
        "The outdoor program builds fitness and resilience through hiking, camping and other challenges."
      ]
    ]
  },
  {
    "type": "structure",
    "eyebrow": "HOW THE TROOP WORKS",
    "title": "Troop Structure at a Glance",
    "items": [
      [
        "Patrols",
        "Small teams of Scouts who camp, cook, and learn together"
      ],
      [
        "Patrol Leaders",
        "Youth who lead their patrol day to day; report to the senior patrol leader"
      ],
      [
        "Senior Patrol Leader",
        "A youth elected by the Scouts; runs troop meetings and activities"
      ],
      [
        "Scoutmaster & Assistant Scoutmasters",
        "Mentor and guide youth leaders; keep the troop safe"
      ]
    ],
    "note": "In a Scouts BSA troop, adults guide and mentor, but Scouts run the show."
  },
  {
    "type": "methods",
    "eyebrow": "THE PROGRAM",
    "title": "The Eight Methods of Scouts BSA",
    "intro": "The tools we use to reach Scouting's four aims — evident in every troop activity.",
    "items": [
      [
        "Ideals",
        "Scout Oath, Law, motto & slogan"
      ],
      [
        "Patrol Method",
        "Small teams elect their own leaders."
      ],
      [
        "Outdoors",
        "Camping & hiking put skills into action."
      ],
      [
        "Advancement",
        "Ranks earned at the Scout's own pace"
      ],
      [
        "Association with Adults",
        "Leaders serve as positive role models."
      ],
      [
        "Personal Growth",
        "Good Turns and steady progress toward goals."
      ],
      [
        "Leadership Development",
        "Every Scout gets a turn to lead."
      ],
      [
        "Uniform",
        "A shared identity worn with pride"
      ]
    ]
  },
  {
    "type": "compare",
    "eyebrow": "WHAT MAKES US DIFFERENT",
    "title": "It's a Youth-Led Troop",
    "intro": "Our job is the process, not the outcome. In practice, that means:",
    "items": [
      [
        "The food on the campout",
        "That the Scouts cooked it"
      ],
      [
        "A sharp-looking flag ceremony",
        "That the Scouts put it together"
      ],
      [
        "Who'd make the best patrol leader",
        "That the Scouts elect one"
      ],
      [
        "Covering the full meeting agenda",
        "That the senior patrol leader is in charge"
      ]
    ]
  },
  {
    "type": "cards protection",
    "eyebrow": "EVERY PARENT SHOULD KNOW",
    "title": "Youth Protection Comes First",
    "intro": "Scouting America has one of the strongest youth-protection programs of any youth organization. Here's what that looks like in our troop:",
    "items": [
      [
        "Safeguarding Youth Training",
        "All registered adult leaders complete Safeguarding Youth Training and renew it on a regular schedule."
      ],
      [
        "Two-Deep Leadership",
        "Two registered, trained adults are present at every troop activity."
      ],
      [
        "No One-on-One Contact",
        "A leader is never alone with a Scout — no exceptions, including all electronic communication such as texting or email."
      ],
      [
        "Speak Up",
        "Any concern is reported immediately to a troop or council leader."
      ]
    ]
  },
  {
    "type": "volunteer",
    "eyebrow": "HOW YOU CAN HELP",
    "title": "There's a Volunteer Role for You",
    "intro": "From our Troop Resource Survey — here's how families pitch in throughout the year.",
    "items": [
      [
        "General Activities",
        [
          "Campouts, hikes & outdoor activities",
          "Troop meetings",
          "Swimming supervision",
          "Accounting",
          "Web management / design",
          "Drawing / art",
          "Transportation — Scouts or gear"
        ]
      ],
      [
        "Special Program Assistance",
        [
          "Serving on boards of review",
          "A minivan or truck for trips",
          "A workshop Scouts can use",
          "Family camping gear to lend",
          "Access to camping property",
          "Contacts for special trips",
          "Helping with troop equipment"
        ]
      ]
    ],
    "note": "Watch for the Troop Resource Survey at an upcoming meeting — every skill helps."
  },
  {
    "type": "numbered",
    "eyebrow": "HOW YOU CAN HELP",
    "title": "Support Your Scout at Home",
    "items": [
      [
        "Encourage Participation",
        "Support full involvement in patrol and troop meetings and activities."
      ],
      [
        "Help with Transportation",
        "Rides to meetings, outings, and campouts keep the program running."
      ],
      [
        "Keep the Uniform Ready",
        "Help ensure it's worn properly – it’s a symbol Scouts take pride in."
      ],
      [
        "Let Your Scout Lead",
        "Encourage them to communicate directly with troop leaders, both youth and adult – that’s how they grow."
      ]
    ]
  },
  {
    "type": "reference",
    "eyebrow": "FOR YOUR REFERENCE",
    "title": "Get to Know Your Troop",
    "intro": "Fill this in and keep it handy — routine communication flows through your Scout, not around them.",
    "items": [
      [
        "TROOP NUMBER",
        "Troop ____"
      ],
      [
        "MEETS",
        "Every _______ from _____ to _____"
      ],
      [
        "MEETING LOCATION",
        "____________________"
      ],
      [
        "MY PATROL",
        "____________________"
      ],
      [
        "PATROL LEADER / PHONE",
        "____________________"
      ],
      [
        "SENIOR PATROL LEADER / PHONE",
        "____________________"
      ],
      [
        "SCOUTMASTER / PHONE / EMAIL",
        "____________________"
      ],
      [
        "ASSITANT SCOUTMASTER",
        "____________________"
      ]
    ],
    "note": "Scouts should reach out to other youth leaders first unless it is a health and safety issue"
  },
  {
    "type": "numbered dark",
    "eyebrow": "NEXT STEPS",
    "title": "Thank You for Joining Our Troop",
    "items": [
      [
        "Join the Troop Committee",
        "Learn more about the troop and how to support your Scout."
      ],
      [
        "Get the Handbook",
        "Pick up the Scouts BSA Handbook and complete any needed paperwork."
      ],
      [
        "Mark Your Calendar",
        "Add troop meetings and upcoming campouts to your family calendar."
      ],
      [
        "Complete Safeguarding Youth Training",
        "Parents are strictly required to be registered adult volunteers only if they are staying overnight at an official event or activity."
      ]
    ],
    "note": "Questions? Reach out anytime — we're glad you're here."
  }
];

const genericOrientationSlides = [
  {
    type: "cover",
    title: "Welcome to Scouting",
    subtitle: "New Scouts & Parents",
    note: "Getting started with your unit"
  },
  {
    type: "numbered",
    title: "Get Ready for Your First Meeting",
    items: [
      ["Check the calendar", "Confirm the meeting date, location and arrival time with a unit leader."],
      ["Get set up", "Ask which forms and registration steps your family needs to complete."],
      ["Meet the group", "Ask a leader to introduce your Scout to the group and explain how meetings are organized."]
    ]
  },
  {
    type: "numbered",
    title: "Prepare for Your First Outing",
    items: [
      ["Read the event details", "Check travel plans, departure time, food arrangements and any activity-specific requirements."],
      ["Pack the essentials", "Use the First Campout Gear guide and ask what the unit has available to borrow."],
      ["Talk with a leader", "Confirm how to handle accessibility needs, required forms and medication before departure."]
    ]
  },
  {
    type: "numbered",
    title: "Stay Involved",
    items: [
      ["Keep track of dates", "Check Upcoming Events for meetings, outings and changes."],
      ["Ask about volunteering", "A unit leader can explain ways for families to help and what training is required."],
      ["Learn about safeguarding", "Use the Scouting America Safeguarding Youth link below the slideshow for current guidance."]
    ]
  }
];

window.createBasecampOrientation = function () {
  const el = id => document.getElementById(id);
  const player = el("orientation-player"), stage = el("orientation-stage"), previous = el("orientation-prev"), next = el("orientation-next"), picker = el("orientation-picker"), full = el("orientation-fullscreen"), status = el("orientation-count");
  let index = 0;
  let slides = orientationSlides;
  function node(tag, cls, value) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (value !== undefined) n.textContent = value;
    return n;
  }
  const add = (parent, tag, cls, value) => parent.appendChild(node(tag,cls,value));
  function render() {
    const slide = slides[index], article = node("article","orientation-slide "+slide.type), content = add(article,"div","orientation-content");
    article.setAttribute("aria-label","Slide "+(index+1)+": "+slide.title);
    if (slide.eyebrow) add(content,"p","orientation-eyebrow",slide.eyebrow);
    add(content,"h3","orientation-title",slide.title);
    if (slide.subtitle) add(content,"p","orientation-subtitle",slide.subtitle);
    if (slide.intro) add(content,"p","orientation-intro",slide.intro);
    if (slide.items) {
      const grid = add(content,"div","orientation-items");
      if (slide.type === "compare") {
        add(grid,"h4","orientation-comparison-head","IT'S NOT ABOUT…");
        add(grid,"h4","orientation-comparison-head","…IT'S ABOUT");
        for (const [left,right] of slide.items) {
          add(grid,"div","orientation-compare-left",left);
          add(grid,"div","orientation-compare-right",right);
        }
      } else {
        slide.items.forEach(([title,body],i) => {
          const card=add(grid,"div","orientation-item");
          if (slide.type.includes("cards") || slide.type.includes("numbered")) add(card,"span","orientation-number",String(i+1));
          const details=add(card,"div","orientation-details");
          add(details,"h4","orientation-item-title",title);
          if (Array.isArray(body)) {
            const ul=add(details,"ul","orientation-list");
            body.forEach(line=>add(ul,"li","",line));
          } else add(details,"p","orientation-item-body",body);
        });
      }
    }
    if (slide.note) add(content,"p","orientation-note",slide.note);
    const footer=add(article,"div","orientation-brand");
    footer.setAttribute("aria-label","Scouting America");
    add(footer,"span","orientation-brand-bar","");
    add(footer,"span","orientation-brand-text","Scouting America");
    stage.replaceChildren(article);
    picker.value=String(index);
    status.textContent="Slide "+(index+1)+" of "+slides.length;
    previous.disabled=index===0;
    next.disabled=index===slides.length-1;
  }
  function go(value) {
    if (!Number.isInteger(value)) return;
    index=Math.max(0,Math.min(slides.length-1,value));render();
  }
  function populatePicker(){
    picker.replaceChildren(...slides.map((slide,i)=>{
      const option=node("option","",(i+1)+". "+slide.title);
      option.value=String(i);
      return option;
    }));
  }
  previous.addEventListener("click",()=>go(index-1));
  next.addEventListener("click",()=>go(index+1));
  picker.addEventListener("change",()=>go(Number(picker.value)));
  player.addEventListener("keydown",e=>{
    if (e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.matches("select,input,textarea")) return;
    if (e.key==="ArrowLeft"||e.key==="PageUp") {e.preventDefault();go(index-1);}
    else if (e.key==="ArrowRight"||e.key==="PageDown") {e.preventDefault();go(index+1);}
    else if(e.key==="Home"){e.preventDefault();go(0);}
    else if(e.key==="End"){e.preventDefault();go(slides.length-1);}
  });
  function syncFull() {
    const active=document.fullscreenElement===player;
    full.textContent=active?"Exit fullscreen":"Fullscreen";
    full.setAttribute("aria-pressed",String(active));
  }
  full.hidden=!(document.fullscreenEnabled&&player.requestFullscreen);
  full.addEventListener("click",async()=>{
    try {if(document.fullscreenElement===player) await document.exitFullscreen();else await player.requestFullscreen();}
    catch {el("orientation-view-status").textContent="Fullscreen is unavailable in this browser.";}
  });
  document.addEventListener("fullscreenchange",syncFull);
  return {
    open(legacy=true){
      slides=legacy?orientationSlides:genericOrientationSlides;
      populatePicker();
      go(0);
      el("orientation-view-status").textContent="";
    },
    close(){if(document.fullscreenElement===player)document.exitFullscreen().catch(()=>{});}
  };
};
