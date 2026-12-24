/**
 * Capstone briefs, edition 2. One made-up product, Kursi, runs through all nine.
 *
 * Every line of guidance in a starter template is a whole line in *italics*, so the
 * submission check can tell guidance the learner left behind from their own words.
 * The numbers in the data packs are checked in lib/__tests__/capstone-briefs.test.ts.
 */

import type { CapstoneBrief } from './capstones'

const ABOUT_KURSI = `### About Kursi
Kursi is an appointment booking app for small salons, clinics and tutors, usually 1 to 10 staff. The owner adds services and opening hours, then shares a booking link. Customers book from the link without an app or an account. Kursi is free up to 30 bookings a month, then $15 a month for each business.

Kursi is made up for this course, and so is every number and quote about it.`

const foundations: CapstoneBrief = {
  title: 'Product Opportunity Brief & Problem Definition',
  tagline: 'Turn raw numbers, quotes and support tickets into one clear problem worth solving.',
  estimatedHours: '2 to 3 hrs',
  competencyCluster: 'strategy',
  deliverableType: 'Opportunity Brief',
  scenario:
    'You are the first product manager at Kursi. Most owners who sign up never get a single booking. The founders want a short brief that says what the problem is, who has it and how we would know it is fixed. They have asked you not to propose a feature yet.',
  instructions: [
    'Read the data pack and find where owners stop. Look at the share lost and the number lost.',
    'Pick one problem and one group of owners. Say why this one comes first.',
    'Back each claim with a number, quote or ticket from the pack, and say what you still do not know.',
    'Write the job the owner is trying to get done, then set the numbers you would watch.',
  ],
  learningObjectives: [
    'Frame a problem from evidence without jumping to a solution.',
    'Use Jobs to Be Done to describe what a user is trying to achieve.',
    'Choose success and guardrail metrics for a problem.',
  ],
  requirements: [
    {
      id: 'req_problem',
      label: 'Problem Statement',
      description: 'Names who is stuck, where and how many, using at least two pieces of evidence from the pack. Does not name a feature.',
    },
    {
      id: 'req_personas',
      label: 'Target Segment',
      description: 'Picks one type of owner, says why them first, and names one group you are leaving out for now.',
    },
    {
      id: 'req_jtbd',
      label: 'Jobs to Be Done',
      description: 'One job in the form "When..., I want to..., so that..." (or "so I can..."), tied to a quote. The outcome is about the owner, not about Kursi.',
    },
    {
      id: 'req_metrics',
      label: 'Success Metrics & Risks',
      description: 'One main metric with today\'s value and a target, one guardrail, and the assumption that would sink the brief if it is wrong.',
    },
  ],
  minWordCount: 250,
  dataPack: `${ABOUT_KURSI}

### Owners who signed up in one month, each counted for 14 days
| Step | Owners | Of the step before |
|---|---|---|
| Signed up | 4,000 | |
| Added a service and opening hours | 2,600 | 65% |
| Shared the booking link | 1,040 | 40% |
| Got a first booking within 14 days | 780 | 75% |
| Still using Kursi 14 days after signing up | 546 | 70% |

### The same month by type of business
| Type | Signed up | Shared the link |
|---|---|---|
| Salons | 2,000 | 640 |
| Clinics | 1,200 | 240 |
| Tutors | 800 | 160 |

### What owners said
- "I set up my services in ten minutes. Then it said share your link, and I thought, share it where?" (salon, 3 staff)
- "If I send my customers a link out of nowhere, they will ask if I am closing down." (salon, works alone)
- "I was not sure if people could see my personal number, so I did not send it." (tutor)
- "Reception keeps a paper diary. If both run together we will double-book someone." (clinic, 6 staff)
- "Once the first customer booked by herself, I stopped picking up the phone during a haircut." (salon, 2 staff)
- "Do you have a loyalty card? My last app had one." (salon, 4 staff)

### Support tickets last month
| Ticket | Count |
|---|---|
| How do I see what my customer sees before I send the link? | 31 |
| Can I import the appointments I already have? | 22 |
| How do I change the colour of my page? | 14 |
| A customer booked a time when I was closed | 9 |`,
  examples: {
    weak: {
      text: 'Users are dropping off during onboarding because the app is confusing. We should add tooltips and a progress bar to improve the experience.',
      note: 'No number, no named user and no evidence. "Confusing" is a guess, and the second sentence is already a solution.',
    },
    strong: {
      text: 'Some owners get bookings at times they are closed. Nine tickets said so last month, out of 2,600 owners who had set their hours. It looks rare, but each one may mean moving or cancelling a booking, which is my assumption. The evidence is thin: I have tickets, not a count. I would compare booking times with opening hours before calling this a priority.',
      note: 'It says who, how many and what it costs them. It shows where the number comes from, admits what is missing, and does not propose a feature.',
    },
  },
  selfCheck: [
    'Could someone who has never seen the pack tell who has the problem and how big it is?',
    'Can every number in the brief be found in the pack or worked out from it?',
    'Have you taken out every feature idea?',
    'Have you said what you do not know yet?',
  ],
  starterTemplate: `# Product Opportunity Brief: Kursi

## 1. Problem Statement
*Who is stuck, at which step, and how many of them? Point to at least two pieces of evidence.*

## 2. Target Segment
*Which type of owner comes first, and why? Who are you leaving out for now?*

## 3. Jobs to Be Done
*When..., I want to..., so that... Add the quote that led you to it.*

## 4. Success Metrics & Risks
*The main metric, its value today and your target. Then one guardrail that must not get worse.*

*Which assumption would sink this brief if it is wrong? How would you check it?*
`,
}

const discovery: CapstoneBrief = {
  title: 'Interview Synthesis & Opportunity Solution Tree',
  tagline: 'Turn interview notes into insights, map them on a tree and test the riskiest idea.',
  estimatedHours: '3 to 4 hrs',
  competencyCluster: 'discovery',
  deliverableType: 'Discovery Report',
  scenario:
    'Kursi has set one goal for the quarter: more new owners should get a first booking within 14 days. Today 780 of 4,000 do. Your team has interviewed five owners and run a short survey. Work out what is really stopping people, and what to test before anyone builds.',
  instructions: [
    'Read all five interviews before you write anything. Mark what comes up more than once.',
    'Write three insights. Each needs quotes from at least two owners, or one quote and a survey number.',
    'Draw an opportunity solution tree under the goal. Add at least two opportunities, written as needs, not features, and two different solutions under the one you choose.',
    'Pick one branch, name its riskiest assumption and plan a cheap test for it.',
    'Write five questions for the next round of interviews, to fill the biggest gap you found.',
  ],
  learningObjectives: [
    'Turn interview notes into insights that are backed by evidence.',
    'Build an opportunity solution tree from a single outcome.',
    'Write interview questions that do not lead, and test the riskiest assumption first.',
  ],
  requirements: [
    {
      id: 'req_synthesis',
      label: 'Insight Synthesis',
      description: 'Three insights that explain why, not only what. Each has evidence from two places and names the owner it came from.',
    },
    {
      id: 'req_ost',
      label: 'Opportunity Solution Tree',
      description: 'One outcome, at least two opportunities written as needs, and two different solutions under the one you chose.',
    },
    {
      id: 'req_experiments',
      label: 'Assumption Test',
      description: 'The riskiest assumption, a test that needs little or no code, and the result that would make you stop.',
    },
    {
      id: 'req_research_plan',
      label: 'Next Interview Questions',
      description: 'Who you would talk to next and five open questions about what they did, not what they would do.',
    },
  ],
  minWordCount: 300,
  dataPack: `${ABOUT_KURSI}

### Interview notes
**Owner A.** Salon, 2 staff. Shared the link.
- "I put it on my profile on a Sunday. On Monday I had two bookings and I had not touched the phone."
- "Before that I kept three chats open just to agree one time."

**Owner B.** Clinic, 6 staff. Set up, did not share.
- "The paper diary is the truth. If the app and the diary disagree, the diary wins."
- "Reception would have to write everything twice until we switch over."

**Owner C.** Tutor, works alone. Set up, did not share.
- "I wrote the message to the parents three times and deleted it."
- "I did not know if they would see my home address."

**Owner D.** Salon, 4 staff. Set up, did not share.
- "I opened my own link and it offered 7 pm. We close at 6."
- "After that I did not trust it enough to send to a customer."

**Owner E.** Salon, works alone. Shared the link, then stopped.
- "Two customers booked and one did not come. An empty slot costs me the evening."
- "When they call me, I can hear if they are serious."

### Survey: "What is the main reason you have not shared your link?"
212 owners who finished setting up but had not shared. One answer each.
| Reason | Owners | Share |
|---|---|---|
| I do not know what to write to my customers | 68 | 32% |
| It could clash with the diary or calendar I use | 57 | 27% |
| I have not checked that my page is right | 42 | 20% |
| I am worried about people not turning up | 19 | 9% |
| My customers would not use it | 15 | 7% |
| Something else | 11 | 5% |`,
  examples: {
    weak: {
      text: 'Insight: Users want reminders. Opportunity: Add a reminder feature. Test: Ask users if they would like reminders.',
      note: 'The insight is a feature request and the opportunity is the same feature again. Asking people if they would like something almost always gets a yes.',
    },
    strong: {
      text: 'Insight: parents plan tutoring around school, so a time agreed in chat often changes twice. Tutor 2 and Tutor 5 each described redoing their week by hand, and 14 of 60 tutors in the survey called this their main problem. It explains why they keep every booking in chat. I have not heard it from salons, so it may not apply to them.',
      note: 'This one is about a different made-up study, so you can see the shape without copying it. It explains why, gives evidence from two places and says where it may not apply.',
    },
  },
  selfCheck: [
    'Does every insight say why, not only what happened?',
    'If you hide the solutions, do the opportunities still make sense as needs?',
    'Would your test change your mind if it failed?',
    'Do your questions ask about the last time something happened?',
  ],
  starterTemplate: `# Discovery Report: Why Owners Do Not Get a First Booking

## 1. Insight Synthesis
*Three insights. For each one: what is going on, why, and the evidence with the owner or survey number.*

## 2. Opportunity Solution Tree
*Start from the goal: more new owners get a first booking within 14 days. Indent each level with a dash.*

## 3. Assumption Test
*Which branch did you choose? What must be true for it to work? How will you test that, with whom, and what result would make you stop?*

## 4. Next Interview Questions
*Who would you talk to next, and why them? Then five open questions.*
`,
}

const design: CapstoneBrief = {
  title: 'MVP Scope, PRD & Wireframe',
  tagline: 'Scope the smallest version worth testing, then write it up so a team could build it.',
  estimatedHours: '3 to 4 hrs',
  competencyCluster: 'design',
  deliverableType: 'MVP Spec',
  scenario:
    'The team has picked its opportunity: owners finish setting up but do not send the link, because they cannot see what customers will see and do not know what to write. You have one designer, two engineers and three weeks. Write the spec for the first version.',
  instructions: [
    'Name the riskiest assumption, then cut the idea down to what you need to test it in three weeks.',
    'List what is in, what is out, and why each cut is safe.',
    'Write at least two user stories. Give each one a normal case and a case where something goes wrong.',
    'Sketch the main screen as a text wireframe, or paste a link to your own wireframe.',
    'Cover the empty, loading and error states, and how it works with a keyboard and a screen reader.',
  ],
  learningObjectives: [
    'Scope an MVP around the riskiest assumption.',
    'Write user stories with acceptance criteria a team can test.',
    'Show structure with a low-fidelity wireframe and plan for edge cases.',
  ],
  requirements: [
    {
      id: 'req_scope',
      label: 'MVP Scope',
      description: 'The problem, the riskiest assumption, what is in and what is out with a reason for each cut. It fits two engineers and three weeks.',
    },
    {
      id: 'req_user_stories',
      label: 'User Stories & Acceptance Criteria',
      description: 'At least two stories. Each has Given, When, Then for the normal case and for one failure, and a tester could check them.',
    },
    {
      id: 'req_wireframe',
      label: 'Wireframe',
      description: 'The main screen in order, with real button labels and messages. The most important action is easy to spot.',
    },
    {
      id: 'req_edge_cases',
      label: 'Edge Cases & Accessibility',
      description: 'Empty, loading and error states, at least two edge cases, and how the screen works without a mouse or without sight.',
    },
  ],
  minWordCount: 350,
  dataPack: `${ABOUT_KURSI}

### What we know
- 2,600 owners finished setting up last month and 1,040 shared the link.
- In a survey of 212 owners who had not shared, 68 did not know what to write and 42 had not checked that their page was right.
- 31 tickets last month asked how to see the page before sending it.
- One owner opened the page, saw a 7 pm slot after closing time, and never sent the link.

### What already exists
- The public booking page works on phones and computers.
- Owners edit services and hours in one long settings form.
- After setting up, owners see one button: "Copy link".

### Limits
- One designer, two engineers, three weeks.
- Most owners use a phone with a small screen, often between customers.
- Kursi cannot send messages for the owner. The owner sends the message from their own phone.`,
  starterTemplate: `# MVP Spec: Preview and Share

## 1. MVP Scope
*The problem in two sentences, and the riskiest assumption this version tests.*

**In this version**

*What you will build, and the metric that tells you it worked.*

**Not in this version**

*What you cut, and why it is safe to leave out for now.*

## 2. User Stories & Acceptance Criteria
*As a..., I want to..., so that...*

*Given..., when..., then... Write one normal case and one failure for each story.*

## 3. Wireframe
*Sketch the main screen from top to bottom with the real words on it, or paste a link to your wireframe.*

## 4. Edge Cases & Accessibility
*What does the owner see when it is empty, loading or broken? What unusual cases must work? How does it work with a keyboard and a screen reader?*
`,
}

const execution: CapstoneBrief = {
  title: 'Quarterly Roadmap & Trade-off Memo',
  tagline: 'Six good ideas, room for about half of them. Choose, sequence and defend it.',
  estimatedHours: '2 to 3 hrs',
  competencyCluster: 'execution',
  deliverableType: 'Roadmap & Memo',
  scenario:
    'It is planning week at Kursi. Six features are on the table and they add up to 43 engineer weeks. You have 24. Sales and marketing each have a favourite. Decide what gets built, in what order, and tell the people who will be disappointed.',
  instructions: [
    'Score all six features with RICE. Reach and effort are given. You choose impact and confidence, and give a reason.',
    'Check the score against common sense. Say where you overrule it, and why.',
    'Build a Now, Next, Later roadmap. The work in Now must fit in 24 engineer weeks.',
    'Write a memo to the whole team that explains what is not being built this quarter.',
  ],
  learningObjectives: [
    'Use RICE as a tool for thinking and know when to overrule it.',
    'Build a roadmap that fits a real capacity limit.',
    'Explain a trade-off to people who wanted something else.',
  ],
  requirements: [
    {
      id: 'req_scoring',
      label: 'RICE Scoring',
      description: 'All six features scored with correct sums, and a reason for each impact and confidence value.',
    },
    {
      id: 'req_roadmap',
      label: 'Now, Next, Later Roadmap',
      description: 'Written as outcomes, not only feature names. Now adds up to 24 engineer weeks or less and respects the dates in the pack.',
    },
    {
      id: 'req_defense',
      label: 'Trade-off Memo',
      description: 'Starts with the decision, says plainly what was turned down and why, and what would change your mind.',
    },
  ],
  minWordCount: 300,
  dataPack: `${ABOUT_KURSI}

### The six features
| Feature | Reach (businesses a quarter) | Effort (engineer weeks) | What we know |
|---|---|---|---|
| Preview and message helper | 7,800 | 6 | The test version raised link sharing. This finishes it. |
| Reminders before an appointment | 5,000 | 4 | No-shows came up in interviews. 19 of 212 owners in the survey gave them as the main worry. |
| Page colours and logo | 6,000 | 3 | 14 tickets last month. Marketing wants it for the new website. |
| Deposits when booking | 2,500 | 8 | Owners who lose money on no-shows ask for it. Nobody has tested whether customers will pay. |
| Sync with a phone calendar | 3,000 | 10 | 57 of 212 owners fear clashes with the diary they use now. |
| Accounts with many branches | 12 | 12 | Sales has three chains asking. One has 40 branches, worth $600 a month. |

### Limits
- You have 24 engineer weeks this quarter. All six features need 43.
- Deposits cannot start before week 8. The payment company is still checking the account.
- The chain with 40 branches wants an answer within two weeks.

### How to score
RICE = reach x impact x confidence ÷ effort.
- Impact: 3 is massive, 2 is high, 1 is medium, 0.5 is low.
- Confidence: 100% is strong evidence, 80% is some, 50% is mostly a guess.

Worked example with other numbers: reach 5,000, impact 1, confidence 100%, effort 2 gives 5,000 x 1 x 1 ÷ 2 = 2,500.`,
  starterTemplate: `# Quarterly Roadmap & Trade-off Memo: Kursi

## 1. RICE Scoring
| Feature | Reach | Impact | Confidence | Effort | Score |
|---|---|---|---|---|---|
| Preview and message helper |  |  |  |  |  |
| Reminders before an appointment |  |  |  |  |  |
| Page colours and logo |  |  |  |  |  |
| Deposits when booking |  |  |  |  |  |
| Sync with a phone calendar |  |  |  |  |  |
| Accounts with many branches |  |  |  |  |  |

*Why did you choose these impact and confidence values? Where do you overrule the score?*

## 2. Now, Next, Later Roadmap
*Write outcomes, with the feature behind each one. Add up the engineer weeks in Now.*

**Now**

**Next**

**Later**

## 3. Trade-off Memo
*To the whole team. Start with the decision. What are we not doing, who does that hurt, and what would change your mind?*
`,
}

const metrics: CapstoneBrief = {
  title: 'Funnel Diagnosis & Experiment Plan',
  tagline: 'Find where owners drop off, then plan one experiment you could trust.',
  estimatedHours: '3 to 4 hrs',
  competencyCluster: 'growth',
  deliverableType: 'Experiment Plan',
  scenario:
    'Preview and share has been live for three months and sign-ups have grown. The founders want to know what to fix next. You have one month\'s funnel split by device. Find the drop-off that matters most, then plan one experiment to improve it.',
  instructions: [
    'Choose a North Star Metric for Kursi and draw the two or three numbers that feed it.',
    'Read the funnel two ways: the share lost at each step and the number of owners lost. Then compare phone and computer.',
    'Pick one step for one device. Say what you think is happening and what you would ask owners to find out.',
    'Plan one experiment with one main metric. Work out how many owners you need and how many weeks that takes.',
    'Write down what you will do for each result before you start.',
  ],
  learningObjectives: [
    'Break a North Star Metric into numbers a team can move.',
    'Find the drop-off that matters by splitting a funnel into segments.',
    'Plan an experiment with a sample size, a guardrail and a decision rule.',
  ],
  requirements: [
    {
      id: 'req_nsm',
      label: 'North Star Metric & Tree',
      description: 'A metric that shows owners getting value, not only signing up, and the two or three input numbers that move it.',
    },
    {
      id: 'req_dropoff',
      label: 'Funnel Diagnosis',
      description: 'Names the step and device to fix, with correct rates and counts, and why this one beats the next best choice.',
    },
    {
      id: 'req_exp_design',
      label: 'Experiment Design',
      description: 'A hypothesis with a reason, control and variant, one main metric, one guardrail, and a sample size with the sum shown.',
    },
    {
      id: 'req_post_mortem',
      label: 'Decision Rule',
      description: 'Written before the start: what you do if it wins, loses, is unclear, or the guardrail gets worse.',
    },
  ],
  minWordCount: 300,
  dataPack: `${ABOUT_KURSI}

### Owners who signed up in one month, two months ago
| Step | All | On a phone | On a computer |
|---|---|---|---|
| Signed up | 5,000 | 3,500 | 1,500 |
| Added a service and opening hours | 3,300 | 2,100 | 1,200 |
| Shared the booking link | 1,980 | 1,050 | 930 |
| Got a first booking | 1,485 | 735 | 750 |
| Still using Kursi 30 days later | 1,041 | 441 | 600 |

### What else we know
- Setting up means one long form with 14 fields. It is the same form on a phone and a computer.
- Support heard "I will finish it on my laptop later" from several owners. Nobody has counted how many came back.
- Last month owners took 61,000 bookings through Kursi links.

### How many owners do I need?
A quick rule for a test between two groups:

Owners in each group = 16 x p x (1 - p) ÷ d²

- p is the rate today, as a decimal.
- d is the smallest change worth finding, as a decimal.

Worked example with other numbers: 20% today and you want to spot a change of 4 points. 16 x 0.2 x 0.8 ÷ (0.04 x 0.04) = 1,600 in each group, so 3,200 in total.`,
  starterTemplate: `# Funnel Diagnosis & Experiment Plan: Kursi

## 1. North Star Metric & Tree
*The metric, why it shows real value, and the two or three numbers that feed it.*

## 2. Funnel Diagnosis
| Step | Phone: share kept | Phone: owners lost | Computer: share kept | Computer: owners lost |
|---|---|---|---|---|
| Set up |  |  |  |  |
| Shared the link |  |  |  |  |
| First booking |  |  |  |  |
| Still active |  |  |  |  |

*Which step and device will you fix first, and why not the next best one? What would you ask owners to learn the reason?*

## 3. Experiment Design
*If we..., then..., because... Say what each group sees.*

*Main metric, guardrail, sample size with your sum, and how many weeks it will take.*

## 4. Decision Rule
*What will you do if it wins, if it loses, if it is unclear, and if the guardrail gets worse?*
`,
}

const leadership: CapstoneBrief = {
  title: 'Stakeholder Alignment Plan',
  tagline: 'Four people want four different things in two weeks. Find a plan and tell them.',
  estimatedHours: '2 to 3 hrs',
  competencyCluster: 'leadership',
  deliverableType: 'Alignment Plan',
  scenario:
    'The next Kursi release is two weeks away. Sales, engineering, security and the chief executive all want something from it, and there is not enough time for everything. Nobody reports to you. Read what each person said, work out what they really need, and agree a plan.',
  instructions: [
    'For each person, separate what they asked for from what they need. Point to the words that told you.',
    'Decide what ships, what moves and what stops. Check it against the time you have.',
    'Write a short memo to the chief executive that starts with the decision and the ask.',
    'Write the message to the person who loses most. Say no clearly and keep the relationship.',
  ],
  learningObjectives: [
    'Tell a position from the interest behind it.',
    'Lead a group to a decision without having authority over them.',
    'Write a short executive update and give bad news early.',
  ],
  requirements: [
    {
      id: 'req_stakeholder_map',
      label: 'Stakeholder Map',
      description: 'For all four people: what they asked for, what they need behind it, and how much say they have in this decision. Points to the words in the pack, and marks any guess as a guess.',
    },
    {
      id: 'req_resolution',
      label: 'Resolution',
      description: 'What ships, what moves and what stops, with dates that fit the time in the pack. Says who gives up what, and what they get back.',
    },
    {
      id: 'req_exec_comm',
      label: 'Executive Memo',
      description: 'Under 200 words. The first line is the decision, then the reason, the risk, and exactly what you need from the reader.',
    },
    {
      id: 'req_hard_message',
      label: 'The Hard Message',
      description: 'A real message to the person who loses most. It gives the answer early, does not blame anyone, and offers a next step you can keep.',
    },
  ],
  minWordCount: 300,
  dataPack: `${ABOUT_KURSI}

### Monday, two weeks before the release
**Head of sales.** "The chain with 40 branches will sign on Friday if I can promise that each branch manager only sees their own bookings. That is $600 a month. If we say no they go to the other app, and I have already told my team it is coming."

**Engineering lead.** "We worked the last two weekends. We had two outages last month and both were in the booking code. I am not adding branch permissions on top of that. Give us three weeks to clean it up or someone is going to leave."

**Security adviser.** "I found that you can guess a booking link and see the customer's name and phone number. Nobody has used it as far as I can tell. It is about a week of work for one engineer. I would not ship anything else before this."

**Chief executive.** "I am showing the new release to investors three weeks from today. I do not mind what is in it, as long as it works on stage. Please do not surprise me."

### Facts
- The release already holds reminders, which are finished and tested.
- There are three engineers. Branch permissions would take all three about four weeks.
- The clean-up can be split. The part that caused both outages is about one week for two engineers.
- About 14,000 customers have a booking link that could be guessed.`,
  starterTemplate: `# Stakeholder Alignment Plan: The Next Release

## 1. Stakeholder Map
| Person | What they asked for | What they need | How much say they have |
|---|---|---|---|
| Head of sales |  |  |  |
| Engineering lead |  |  |  |
| Security adviser |  |  |  |
| Chief executive |  |  |  |

*Which words in the pack told you what they need?*

## 2. Resolution
*What ships, what moves and what stops? Who does what in each week? Who gives something up, and what do they get back?*

## 3. Executive Memo
*To the chief executive, under 200 words. Decision first.*

## 4. The Hard Message
*To the person who loses most. Write it the way you would send it.*
`,
}

const technical: CapstoneBrief = {
  title: 'Breaking API Change & Migration Plan',
  tagline: 'Change something 46 partners depend on, without breaking their businesses.',
  estimatedHours: '2 to 3 hrs',
  competencyCluster: 'technical',
  deliverableType: 'Migration Plan',
  scenario:
    'Other companies use the Kursi API to show open times and make bookings. The first version has two problems: times have no time zone, and every reply includes the customer\'s phone number. Fixing both will break the code partners have today. Plan the change.',
  instructions: [
    'Say what is changing and why it cannot be done without breaking partners.',
    'Work out who is affected and what you still do not know about them.',
    'Show the old reply and your new one side by side.',
    'Plan the move: notice, a time when both versions run, reminders, and the day the old one stops.',
    'Decide what would make you pause, how you would go back, and what you tell partners first.',
  ],
  learningObjectives: [
    'Treat an API as a promise to the people who build on it.',
    'Plan a migration with an inventory, a dual run and an end date.',
    'Weigh security, partner trust and running costs in one decision.',
  ],
  requirements: [
    {
      id: 'req_tech_context',
      label: 'Change & Impact',
      description: 'What changes, why now, and who is hit hardest, with numbers for each partner group and the gaps in what you know.',
    },
    {
      id: 'req_api_spec',
      label: 'Old and New Reply',
      description: 'Both replies shown. The new one fixes the time zone and the phone number, and you explain each field that changed.',
    },
    {
      id: 'req_migration',
      label: 'Migration Timeline',
      description: 'Dates or weeks for notice, dual run, reminders and shutdown. It respects the contracts and says what the dual run costs.',
    },
    {
      id: 'req_recommendation',
      label: 'Risks & Partner Message',
      description: 'What would make you pause, how you go back, what you do about the phone number before the shutdown, and the first message to partners.',
    },
  ],
  minWordCount: 300,
  dataPack: `${ABOUT_KURSI}

### Who uses the API
| Partner group | Partners | Share of API bookings | We have a contact for |
|---|---|---|---|
| Website builders | 2 | 58% | 2 |
| Clinic software companies | 9 | 27% | 9 |
| Small sites built by freelancers | 35 | 15% | 17 |

The API brings in 12% of all Kursi bookings.

### A booking in version 1
\`\`\`json
{
  "id": "bk_1042",
  "service": "Haircut",
  "time": "2027-03-14 17:30",
  "customer_name": "Sample Customer",
  "customer_phone": "555-0100"
}
\`\`\`

### What we know
- Six partners reported bookings that were an hour or more wrong. All of them serve customers in more than one time zone.
- Only the clinic software companies say they need the phone number. They use it to match patient records.
- Clinic contracts promise six months' notice before a breaking change. The other partners have no contract.
- Running both versions takes about one engineer week every month.
- The team can see which partners still call version 1, by their key.`,
  starterTemplate: `# Breaking API Change & Migration Plan

## 1. Change & Impact
*What is changing and why now? Who is affected, how much, and what do you not know yet?*

## 2. Old and New Reply
*Paste the old reply, then your new one. Explain each field that changed and why.*

## 3. Migration Timeline
| When | What happens | Who does it |
|---|---|---|
|  |  |  |
|  |  |  |
|  |  |  |

*How long do both versions run, what does that cost, and why is that long enough?*

## 4. Risks & Partner Message
*What would make you pause? How do you go back? What happens to the phone number before the old version stops?*

*The first message to partners, as you would send it.*
`,
}

const strategy: CapstoneBrief = {
  title: 'Product Strategy Memo',
  tagline: 'One bet, one honest look at the moat, and one build, buy or partner decision.',
  estimatedHours: '3 to 4 hrs',
  competencyCluster: 'strategy',
  deliverableType: 'Strategy Memo',
  scenario:
    'Kursi has 9,000 active businesses and a big payments company has just launched free booking with its card reader. The board wants a two-page strategy: where will Kursi win in the next 12 months, why would that last, and what will it stop doing?',
  instructions: [
    'Pick one bet for the next 12 months. Write it so that it can turn out to be wrong.',
    'Say what Kursi will not do because of it, and who that disappoints.',
    'Look at what protects Kursi today and what the bet would add. Be honest about what is easy to copy.',
    'Decide whether to build, buy or partner for phone answering, and count the cost of looking after it.',
    'Name the signals you will check after three and six months, and the one that would make you stop.',
  ],
  learningObjectives: [
    'Turn a vision into a bet that can be proved wrong.',
    'Judge how long a competitive advantage will last.',
    'Choose between build, buy and partner with full costs in view.',
  ],
  requirements: [
    {
      id: 'req_bet',
      label: 'The Bet',
      description: 'One customer group, one change and one number by a date, backed by the pack. Names at least one real thing you will stop or refuse.',
    },
    {
      id: 'req_moat',
      label: 'Moat Assessment',
      description: 'What a rival could copy in months and what they could not, and how the bet makes the lasting part stronger.',
    },
    {
      id: 'req_sourcing',
      label: 'Build, Buy or Partner',
      description: 'Compares all three for phone answering on cost, control and upkeep, then picks one that fits the bet.',
    },
    {
      id: 'req_signals',
      label: 'Signals & Stop Rule',
      description: 'What you check at three and six months, with numbers, and the result that would make you drop the bet.',
    },
  ],
  minWordCount: 350,
  dataPack: `${ABOUT_KURSI}

### Where Kursi is today
| Type | Active businesses | Paying | Paying businesses that leave each month |
|---|---|---|---|
| Salons | 5,400 | 540 | 5% |
| Clinics | 1,800 | 450 | 2% |
| Tutors | 1,800 | 110 | 8% |

1,100 paying businesses at $15 a month is $16,500 a month.

### The market
- The payments company gives booking away with its card reader. It has no version for clinics.
- A small rival charges $5 a month and copies new Kursi features within about two months.
- Clinics stay longer because their software partners connect Kursi to patient records. 9 partners do this today.
- In interviews, clinic managers asked for permissions for each staff member. Salon owners asked for deposits.

### Phone answering
Many customers still call. Owners want calls answered and turned into bookings while they work.
| Option | Cost | Notes |
|---|---|---|
| Build | Two engineers for six months, then half an engineer to look after it | Full control. Kursi now has five engineers. |
| Buy | $0.10 for each minute of calls | Live in about four weeks. A busy salon has about 200 minutes a month. |
| Partner | The partner keeps 30% of what owners pay for it | The partner also sells to the small rival. |`,
  starterTemplate: `# Product Strategy Memo: Kursi, the Next 12 Months

## 1. The Bet
*Who, what change, what number, by when? Why this group? What will we stop or refuse to do?*

## 2. Moat Assessment
*What protects Kursi today? What could a rival copy in months? What gets stronger if the bet works?*

## 3. Build, Buy or Partner
*Compare all three for phone answering on cost, control and upkeep. Then choose.*

## 4. Signals & Stop Rule
*What will you check at three and six months? Which result would make you drop the bet?*
`,
}

const capstone: CapstoneBrief = {
  title: 'End-to-End Product Case Study',
  tagline: 'Pull your work from all nine modules into one case study for your portfolio.',
  estimatedHours: '5 to 6 hrs',
  competencyCluster: 'strategy',
  deliverableType: 'Portfolio Case Study',
  scenario:
    'This is your last capstone. Turn your earlier work into one story a hiring manager can read in five minutes. Use Kursi or a product of your own, and cover the same sections either way. Say clearly what is real, what comes from a Kursi pack and what you only expect.',
  instructions: [
    'Reuse your earlier capstones. Choose the parts that show your judgement and cut the rest.',
    'Tell it in order: the problem, what you learned, what you chose, what you turned down and what you expect.',
    'Mark every number as (real), (assumed) or (source: where it came from). Numbers from a Kursi pack are (source: Kursi pack).',
    'Add a risk review that covers privacy, AI and what you would do in a crisis.',
    'Finish with what you would do differently and what you would check first.',
  ],
  learningObjectives: [
    'Tell the story of a product decision from problem to expected result.',
    'Be clear about which numbers are real and which are assumptions.',
    'Review a product for privacy, AI and crisis risks before launch.',
  ],
  requirements: [
    {
      id: 'req_summary',
      label: 'Summary',
      description: 'The problem, your decision and the expected result in under 150 words. Someone who has never heard of the product can follow it.',
    },
    {
      id: 'req_discovery_strat',
      label: 'Discovery & Strategy',
      description: 'The evidence that led you to the problem, and why it was worth solving before others.',
    },
    {
      id: 'req_prd_design',
      label: 'Solution & Trade-offs',
      description: 'What you would build first, the main flow, and at least two options you turned down with reasons.',
    },
    {
      id: 'req_metrics_retrospective',
      label: 'Expected Results & Lessons',
      description: 'The result you expect and how you would measure it. Every number is marked real, assumed or with its source. Says what you would do differently.',
    },
    {
      id: 'req_risk_review',
      label: 'Risk Review',
      description: 'One privacy, one AI and one crisis risk that fit this product, each with how you would lower it and who acts first.',
    },
  ],
  minWordCount: 600,
  dataPack: `${ABOUT_KURSI}

### For the risk review
Use these if your case study is about Kursi. If it is about your own product, write your own.
- **Privacy.** Clinics can add a note to a booking, such as the reason for a visit. Notes are kept for ever and every staff member can read them.
- **AI.** The team wants an assistant that answers customer messages and books for them. In a trial with 200 messages it booked the wrong service 11 times.
- **Crisis.** On a Saturday morning a bug lets two customers book the same slot. It takes four hours to notice, and 300 businesses are affected.`,
  starterTemplate: `# Product Case Study

## 1. Summary
*The problem, your decision and the result you expect, in under 150 words.*

## 2. Discovery & Strategy
*What evidence led you here? Why this problem before the others?*

## 3. Solution & Trade-offs
*What would you build first, and how does the main flow work? Which options did you turn down, and why?*

## 4. Expected Results & Lessons
*What do you expect to happen, and how would you measure it? Mark every number as (real), (assumed) or (source: ...).*

*What would you do differently, and what would you check first?*

## 5. Risk Review
**Privacy**

*What could go wrong with people's data, and how would you lower the risk?*

**AI**

*Where could an automated answer be wrong, who would it hurt, and when does a person step in? If your product has no AI, say why.*

**Crisis**

*What is the worst day you can imagine? What happens in the first hour, and what do you tell users?*
`,
}

/** Keyed by capstone slug, in module order. The Growth module's capstone lives under `metrics`. */
export const CAPSTONE_BRIEFS_V2: Record<string, CapstoneBrief> = {
  foundations,
  discovery,
  design,
  execution,
  metrics,
  leadership,
  technical,
  strategy,
  capstone,
}
