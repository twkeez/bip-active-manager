import type { Guide } from "@/lib/guide/types";

// THE TEAM GUIDE. One entry per sidebar link, in sidebar order. When you add,
// rename, move or change a sidebar tool, update its entry here (and `updated`).
// lib/guide/content.test.ts fails when the sidebar and this file disagree.
// Plain English, written for the team: what it's for, what you can do there,
// and anything that would otherwise surprise you.

export const GUIDE: Guide = {
  updated: "December 10, 2026",
  intro: [
    "BIP Control is Beyond Indigo's home base for running client work: who our clients are, what they bought, what they're waiting on, how their marketing is performing and what we need to do next.",
    "This guide walks through the sidebar from top to bottom, in its six sections: Home, Clients, Reporting, Onboarding, Playbook and Admin. Each tool says what it's for, what you can do there, and anything good to know before you rely on it.",
  ],
  basics: [
    {
      heading: "Signing in",
      body: "Use your @beyondindigo.com Google account. Nobody else can sign in.",
    },
    {
      heading: "Admins vs. strategists",
      body: "Tools marked Admins are only in an admin's sidebar. Strategists start from Clients, where each client's page links out to the tools for that client.",
    },
    {
      heading: "Where the data comes from",
      body: "Basecamp, Google Ads, Google Analytics, Search Console, Business Profiles and Facebook and Instagram sync in on a schedule. Data health shows anything that failed or came back incomplete.",
    },
    {
      heading: "AI features cost money",
      body: "Research and summary tools call paid AI. They say so before they run; use them on purpose, not to see what happens.",
    },
  ],
  sections: [
    {
      title: "Home",
      intro: "Your day: who's waiting on us, last month's reports, and the clients you're keeping a close eye on.",
      items: [
        {
          href: "/home",
          label: "Home",
          purpose: "Where the day starts: who's waiting on a reply from us in Basecamp, and which of last month's reports aren't sent yet, for your clients or for everyone.",
          youCan: [
            "Switch between My clients (clients whose Strategist on the Master Sheet names you, alone or shared like Daniel/Tom) and Everyone",
            "Open a client waiting on us, or their last Basecamp message",
            "Open a report that isn't sent yet",
            "In Everyone, see each strategist's numbers side by side",
            "Admins and the people who get the sheet emails see Sheet issues: rows on the Master Sheet or the tracking sheet the morning read couldn't match, problems logged from the Client Services Tracking sheet, and open This looks wrong reports. Mark each one Fixed on the sheet or Not a problem",
          ],
          notes: [
            "The Basecamp numbers are the Response Report's, and the report states are Monthly reports'. Go there for every client, other months and the actions.",
            "The reports shown are for last month, the month reports are written for. It moves on at the start of each month.",
            "Report tracking began November 25, 2026. An October report finished before then shows Not started until it's marked on Monthly reports.",
            "Strategists in the Everyone table are named as in column I of the Master Sheet.",
            "Home only shows things; nothing is changed or sent from it, except closing a sheet issue.",
            "Sheet issues show for admins and the people ticked under Who gets the emails on the Team page. Anyone who can't open Home sees them at the top of Clients.",
          ],
        },
        {
          href: "/response-report",
          label: "Response Report",
          purpose: "Every Master Sheet client with a Package: who spoke last, when we last replied, and when the client last reached out.",
          youCan: [
            "Switch between Waiting on us, Haven't heard from us, Waiting on client, No activity and All",
            "Mark a client low contact (or remove it) from the row's menu, or on the client's page",
            "Mark a client cancelling or a former client from the row menu or the client page; it moves to the Excluded list at the bottom, where it can be put back",
            "Open Not on the Master Sheet to see Basecamp projects with no roster client behind them (they aren't counted in the numbers)",
            "Sort, search and filter by who replied last",
            "Notify a strategist by email (it then appears on the Follow-ups tab)",
            "Dismiss a project, or stop tracking one that isn't on the Master Sheet (with a reason), or restore it",
            "Admins: on the Follow-ups tab, see what you've asked strategists to do, mark items done, and reopen anything finished in the last 30 days",
          ],
          notes: [
            "Data comes from the Basecamp sync (the last sync time is shown) and goes back about 180 days.",
            "The roster line at the top counts every client on Master Sheet 2026 with a Package, and names any that aren't matched to a client with a Basecamp project. Clients are matched by exact name only; the sheet is re-read every morning.",
            "Haven't heard from us means we spoke last (or not at all) and our last post is 15 or more days old; 30 or more for low-contact clients and clients whose Strategist on the sheet is Alex. A client waiting on us is listed there only.",
            "Low contact also lists the client as Paused, so use it only for deliberately quiet accounts.",
            "Excluded clients are counted in the roster line and listed with who marked them and when; they are never dropped without a trace.",
            "The roster line also names any Basecamp project that more than one client record points at. Two Master Sheet practices sharing one project is fine; anything else is listed as wiring to fix on Project Wiring.",
            "The line at the top says how many Master Sheet clients were checked and names every one not reported: not matched, excluded, or could not be read (a failed sync, or a project Basecamp no longer lists). Those rows carry a red Could not be read note.",
            "Only Basecamp is read: email, calls and meetings don't count as contact here.",
            "The sheet decides who is covered: a roster client shows even if its project was marked not tracked, the strategist shown is the one on the sheet, and two practices sharing one Basecamp project each get a row.",
            "Follow-ups close themselves when the person replies in that Basecamp thread. Overdue ones get one reminder email, then appear in the morning email until they're closed.",
          ],
        },
        {
          href: "/client-watch",
          label: "Poobah Client Watch",
          adminOnly: true,
          purpose: "A close-watch list for clients we're worried about: a current status, open items, a running log and account basics for each.",
          youCan: ["Add a client to the watch list", "Filter by status", "Update a client's status, open items and log"],
          notes: [
            "Claude can read and update it too. Every change records who made it and when; nothing is deleted.",
            "Through the same connector, Claude can also read the Basecamp Response Report and the Basecamp conversation of any Master Sheet client with a Package, whether or not it is on the watch list. Each answer says how many clients were checked and names any that could not be read.",
            "This is separate from the daily \"Client watch\" routine in Coal Mines.",
          ],
        },
      ],
    },
    {
      title: "Clients",
      intro: "The client directory, each client's page, and Review Pulse.",
      items: [
        {
          href: "/dashboard/clients",
          label: "Clients",
          purpose: "The client directory, and the way into everything about one client.",
          youCan: [
            "Search by client or strategist, and filter by strategist, status or service",
            "Open a client to see their pulse (hours, communication, connections, last report, website stage), plan and tier, onboarding research, and linked accounts",
            "From a client's page, see their reporting, SEO, ads, social and sitemaps",
            "On the Connections tab, set the client's IDs, contact, city, tracked keywords and the ZIP codes the monthly rankings scan checks",
            "If a client's services or hours look wrong, press This looks wrong under Plan: it emails the people who keep the tracking sheet",
          ],
          notes: [
            "New clients come in through Onboarding.",
            "Services (SEO, PPC, social media, reviews, blog posts) and package and strategist hours come from the Marketing Services Tracking sheet and can't be edited in the app. They're fixed on the sheet, and the app picks the change up the next morning.",
            "Onboarding research on a client's page is a dated snapshot and doesn't refresh on its own.",
          ],
        },
        {
          href: "/review-pulse",
          label: "Review Pulse",
          adminOnly: true,
          purpose:
            "Google reviews for every reputation (ORM) client: rating, review count, how many new reviews come in each month, and a review link and QR code to hand the practice.",
          youCan: [
            "See every ORM client on one page, with the ones that need a look first: no new review in 30 days, a failing nightly check, or no Google Place ID",
            "Open a practice for its review pace by month, what it would take to raise the shown rating, and what one bad review would do",
            "Copy the practice's Google review link, or download its QR code as a PNG or as an SVG for printing",
            "Print review cards (four to a letter sheet, to cut out) or a fold-in-half table tent with the practice's name and QR code",
            "Compare a practice with the vets Google Maps shows nearby: where it places on review count and rating, and each competitor's figures",
            "Read what reviewers say: the themes they praise, the concerns they raise, and a few things worth acting on, with short quotes",
            "See alerts for new one- and two-star reviews and rating drops, each with a suggested reply you can copy and post from the practice's Google Business Profile",
          ],
          notes: [
            "Figures come from the nightly Business Profile check of ORM clients, so Review Pulse costs nothing extra to run. They are net: a review Google removes lowers that month's count.",
            "Months without a nightly check near both ends are left blank rather than shown as zero. Checks run without gaps from mid-September 2026.",
            "Alerts are checked each morning after the nightly Business Profile check and emailed to Tom. Reviews are pulled only when a practice's review count went up, about 0.3 cents a pull. The first check of a practice only sets a starting point, so older bad reviews are not alerted.",
            "Suggested replies are written by Claude: read and adjust before posting. They never confirm the reviewer is a client or mention pets, treatment or staff.",
            "Print at 100% scale, not \"fit to page\", so the cards cut out at 4¼ × 5½ inches. Scan one with a phone before printing a stack.",
            "Nearby competitors are checked on the 2nd of each month (about 0.2 cents a practice), or on demand with Check again. It is one Google Maps search for \"veterinarian\" from the practice's location, showing up to 8 other vets; the practice's own figures come from the nightly check.",
            "Review themes are made on the 3rd of each month, or with Refresh (about 7 cents a practice, a minute or two): the newest 100 Google reviews are pulled, then Claude summarises the last 12 months of review text, up to 150 reviews. Quotes are checked word for word against the reviews; counts are approximate. Practices with fewer than 5 reviews with text in a year are not summarised.",
          ],
        },
      ],
    },
    {
      title: "Reporting",
      intro: "What clients see about their results.",
      items: [
        {
          href: "/reporting",
          label: "Monthly reports",
          purpose:
            "Every client with a Package on the Master Sheet, and where its report stands for the month: Not started, Draft, Reviewed or Sent.",
          youCan: [
            "Pick a month and filter by state or strategist",
            "Open a client's report, then start its draft, mark it reviewed, or mark it sent and say how it went out",
            "On the report's Summary tab, write the month's summary and next steps, or have AI draft them from the report's numbers, then edit and approve them",
          ],
          notes: [
            "Strategists see only their own clients, and need Reporting opened for them on the Team page.",
            "Report numbers come from each source's latest finished sync, so they may not line up exactly with the calendar month.",
            "Nothing AI-written goes to a client by itself. A summary shows on the PDF and Word report only once a strategist approves it, changing it takes it off until it's approved again, and a report can't be marked Reviewed or Sent (or its Snapshot emailed) while a summary waits for approval.",
            "Sending a Client Snapshot email marks that client's report sent by Snapshot, for the month most of the snapshot covers. Downloading a PDF or Word file doesn't, because a download doesn't mean the client has it.",
          ],
        },
        {
          href: "/client-snapshot",
          label: "Client Snapshot",
          adminOnly: true,
          purpose:
            "The Monthly Snapshot pilot: a simple client-facing page with a few key numbers and the work we did, to replace AgencyAnalytics dashboards.",
          youCan: [
            "Open any client's snapshot to preview it",
            "See which clients are in the pilot, when each was last published and sent, and how often it's been viewed",
          ],
          notes: ["Clients only see what you publish, at their own private link on the client reports site."],
        },
        {
          href: "/website-audits",
          label: "Website & AI Audit",
          adminOnly: true,
          purpose:
            "A full audit of any client's or prospect's website, delivered as a branded Beyond Indigo report: technical crawl, outside authority, how AI search sees the practice, content and trust signals, and a citability score.",
          youCan: [
            "Start an audit for a client, or any prospect's website",
            "Run each step and see its findings, each traced to the URLs behind it",
            "Print the Client highlights: the only copy that goes to a client",
            "Print the Team worklist for whoever is fixing the site",
            "For a prospect, open the Prospect report and save it as a PDF to send; for a client, the Full audit (internal) is the same document for our own use, not for sending: summary, the ranked action plan, AI visibility by platform, trust signals, technical findings, and a methodology appendix with the exact questions asked",
            "Compare the practice's Google rating and review count with the vets near it, and, when it also offers grooming, boarding, daycare or training, with the businesses that only do that",
            "Re-run a domain later: the report adds a \"last run\" column so you can show what moved (it compares with the last audit from at least 20 hours earlier, so same-day re-runs don't count)",
            "Download the page-by-page crawl as a spreadsheet, or the whole audit as JSON",
          ],
          notes: [
            "Steps: technical crawl (free), authority & reviews (a few cents), reviews vs. competitors (about 1¢), AI visibility (about 7¢ a question, up to about $1.25), and content, trust signals & the citability score (about 25–40¢ in Claude). The report button appears once the score exists. Paid calls are recorded, though the AI Spend page that listed them is parked. Score weights are in lib/website-audit/config/score-weights.json.",
            "Reviews vs. competitors searches Google Maps from the practice's own listing, so run it after authority & reviews. A side service counts as offered when it's on the Google listing's categories, the website menu, a non-blog page address or a service page; blog posts don't count.",
            "The headline \"AI recommends you\" percentage counts only the questions about finding a vet or a service near the practice. The three everyday pet-care questions are a small sample shown separately: they don't name the town, so local practices are rarely quoted. Older audits are read the same way, so their percentage is higher than it used to print.",
            "The Client highlights opens with two standard sections. \"How Beyond Indigo is preparing you for AI search\" says we follow the changes so the client doesn't have to, and lists what we are doing for them (the llms.txt and structured data lines appear only when the audit found them on that website). \"What to do when AI comes up\" covers five situations: a report saying the site isn't ready for AI, an AI tool reviewing their site, someone promising AI results, an AI tool leaving them out or getting a fact wrong, and news that everything has changed again. The wording is the same for every client.",
            "The Client highlights has a reviews section, \"Your Google reviews, and why they matter more now\": the practice's rating and standing, how many reviews arrived in the last 90 days, up to three things clients said in their own words, and a plain explanation of why reviews count in Google and in AI answers, with the practice's own number of AI answers that listed a review site among their sources. Limits: only the 20 most recent Google reviews are read; quotes come only from five-star reviews and only where the words were confirmed to be in the review; \"a review site\" means Google, Yelp, Facebook, Nextdoor, the Better Business Bureau or Birdeye appearing in an answer's sources, which doesn't prove the answer used a review. The section is left out when no Google listing was found.",
            "The team worklist also lists pictures with no alt text, or alt text that isn't a description (a placeholder such as \"Business Logo Alt Tag\", a file name, a single letter), with the picture's file name and where on the page it is. A logo in the top bar is listed once. This is for the team only: it never prints in a client's or prospect's report and doesn't change the score. Limits: 40 problem pictures are kept per page; only pictures written into the page are seen, not background pictures or ones a script adds later; whether a real-looking description is accurate isn't checked; and audits crawled before December 2, 2026 don't have this until the free crawl step is run again.",
            "The team worklist says where on the page each spelling mistake and broken link is: the phone menu (the slide-out menu behind the three-line icon, which can't be seen on a desktop screen), the top bar, the footer, or the page's own content with the heading it sits under. A mistake in a shared part is listed once, to fix once. Limits: the first 3,000 characters of each shared part and the first 80 headings of a page are kept; a part is recognised by the names site builders and themes give it, so an unusual theme can still come back as \"the page's own content\"; and audits crawled before December 2, 2026 don't have this until the free crawl step is run again.",
            "The \"looking for a vet\" questions depend on the kind of practice. A house-call practice is asked about mobile and at-home vets, an emergency hospital about emergency and after-hours care, an urgent care practice about urgent and same-day care, and a cats-only practice about cat vets; everyone else gets the general questions. The kind is read from the practice's name and its homepage title and description, and the audit screen and the report's appendix say which was used and why. It can't be changed by hand yet, and an unfinished AI step keeps the questions it started with. A hospital that also offers urgent care counts as a general practice.",
            "AI visibility shows two separate measurements: our fixed prompt set asked today, and DataForSEO's database of AI answers observed over about 90 days. The prompts are edited in lib/website-audit/config/prompts.json.",
            "Website health in the report lists red items first. Each says how to fix it and lists every page affected, with clickable links: for a broken link, the page it sits on (with its title), the link's words, the sentence around it to search for, and the live page it probably should point to (crawls from November 11, 2026 on; re-run the free technical crawl on older audits).",
            "The crawl has limits: 500 sitemap addresses, 60 addresses outside the sitemap, 200 links to other websites, 150 files, 200 links and 12,000 characters of text per page, and a 4-minute time budget. Whenever one is reached, a \"Cut short on this run\" note under the technical findings and in the report's Website health section says exactly what was left out. The same note lists what the crawl never checks, such as pictures shown on a page and links with a \"?\" in the address.",
            "The crawl also reads pages your site links to that aren't in the sitemap (one step deep) and checks links to PDFs, images and documents (up to 150). If no sitemap can be read, or the site's server blocks the crawler, the first finding says in red that no pages were checked.",
            "Links to other websites are checked too (up to 200 per crawl, 100 per page). One is reported as dead only when its page is certainly gone or the website no longer exists, checked twice. Sites that refuse crawlers (Facebook and similar) are counted as \"couldn't be confirmed\", not as dead.",
            "Every step's button says what pressing it costs. AI visibility is the expensive one (about 7 cents a question; up to 18 questions, so about $1.25 a run at most) and asks before running a second time. Content re-reads only pages that changed since their last reading, so a re-run costs from nothing up to about 30 cents; the screen says how many readings were kept. The crawl, the score, all report versions and the worklist are free.",
            "The score's services part counts services named on several pages (usually the menu) that no service page covers. It is counted from the page readings, so an unchanged website scores the same on every run.",
            "Spelling mistakes are reported only when the page really shows those words and the fix is a small correction. Web addresses, abbreviations (\"Hwy\"), hyphen style and accepted spellings (\"preventative\") are left out. If an AI tool couldn't answer some questions, the AI section says how many were left out.",
            "The Client highlights compares the practice with the vets Google Maps shows near it, in its reviews section: how its rating stands among them, and how its number of reviews stands, naming up to three with more. It is counted from one Maps search on the day of the audit, and says so; another search or day can show a different set. It states the comparison whichever way it falls, so read it before sending.",
            "A client's audit prints three versions, and only one goes to the client: the Client highlights. The Full audit (the score, the action plan and every website finding) and the Team worklist are internal, and both say so at the top. An audit of a prospect's website prints a Prospect report in place of the Full audit; it says \"Your web developer\" where ours says \"Beyond Indigo\". Links above the report switch between the versions an audit has, and an old link without a version opens the highlights for a client.",
            "Client highlights (the main button on a client's audit screen, or the first version link): the only copy to hand a client, short and good-news. It gives no score and no percentage; it shows their Google rating, where AI recommends them, their Google standing, what the website already does well, and what makes them different. It leaves out every website finding, fix list and comparison that isn't in their favour, so it is not the whole picture: its last line says the strategist has the full audit.",
            "Team worklist (button on the audit screen, or the third version link): an internal printout of every job with tick boxes, never for the client. It comes in two parts. Part 1 is for the Beyond Indigo team to fix: the action-plan jobs for us, the fix-once jobs for the whole site, then every page with its broken links and spelling mistakes. Part 2 is for the strategist to recommend to the client: the action-plan steps only the practice can do, each with the reason to give them, and the suggested headline changes, which wait for the client's OK. The split follows the action plan, which labels each step as the practice's or the web developer's; a step it labels wrongly lands in the wrong part. The Full audit leaves that detail out and shows each Website health item as one line.",
            "A red \"may be mixing up different practices\" warning means the Google listing links to another website, the listing is in another state, or the home page names another state. The website and listing come from the client record: correct it, then start a new audit. The report won't open the print dialog by itself while the warning stands.",
          ],
        },
      ],
    },
    {
      title: "Onboarding",
      intro: "Bringing a new client in.",
      items: [
        {
          href: "/onboarding",
          label: "Onboarding",
          adminOnly: true,
          purpose:
            "Onboard a new client: upload the pipeline form (and the website team's kickoff doc), check the practice details, and research runs on its own. You finish with the Basecamp kickoff message and the client's plan document.",
          youCan: [
            "Start a new client, or pick up one that's onboarding now",
            "Fill in practice details: street, ZIP, practice type, opening date, ad budget, what counts as a lead",
            "Mark onboarding done to take a client off the list",
          ],
          notes: [
            "Research uses paid AI with web search. It won't run without the client's state, and it refuses results about the wrong place.",
          ],
        },
      ],
    },
    {
      title: "Playbook",
      intro: "What we sell, what we promise and how we do the work.",
      items: [
        {
          href: "/services",
          label: "Services & Tiers",
          purpose: "What we offer and how the Foundation, Premium and Premium Plus plans differ.",
          youCan: ["Browse the tier tables", "Admins can edit them"],
          notes: [
            "Opened from a client's page, it shows that client's own plan instead of the full catalogue. Onboarding and the client document use these tiers.",
          ],
        },
        {
          href: "/playbook",
          label: "Service Playbook",
          purpose: "Best practices, deliverables and guidelines, by service and tier.",
          youCan: ["Browse by service and expand items", "Admins can add, edit and delete items"],
        },
        {
          href: "/client-expectations",
          label: "Client Expectations",
          adminOnly: true,
          purpose:
            "The shared wording behind each client's \"Your Marketing Plan & Expectations\" document, and where you produce a client's branded PDF or Word copy.",
          youCan: [
            "Edit the text for each service, including the \"What we need from you\" checklist",
            "Reorder sections and manage the glossary",
            "Pick a client and generate their document",
          ],
          notes: [
            "A client's document only includes the services they have. Each tier's real scope sits beside the text so we don't promise extra work.",
          ],
        },
        {
          href: "/onboarding-settings",
          label: "Onboarding Basecamp Message",
          adminOnly: true,
          purpose: "The master Basecamp kickoff message posted to every new client.",
          youCan: ["Write shared wording for each service, plus wording for each tier", "See what each tier includes while you write"],
          notes: ["Each client gets their tier's wording, or the shared wording when a tier's box is empty. Practice details fill in automatically."],
        },
      ],
    },
    {
      title: "Admin",
      intro: "Admins only: people and access, the early-warning checks and account wiring.",
      items: [
        {
          href: "/team",
          label: "Team",
          adminOnly: true,
          purpose: "Manage who can sign in and what they can see.",
          youCan: [
            "Invite a teammate as a Strategist or Admin",
            "Change someone's role",
            "Make a set-password link to send them yourself",
            "Set the name each person goes by in the Master Sheet's Strategist column",
            "See the names to fix (a Strategist name that fits nobody, or two people) and what the next refresh will change",
            "Under Services and hours, see which clients' services and hours the tracking sheet would change, before and after, and turn copying on or off",
            "See open This looks wrong reports, mark them fixed or not needed, and choose who gets those emails",
            "Under Hidden clients, hide a client that isn't on the Master Sheet, or bring a hidden one back. Nothing is deleted: a hidden client just drops out of the client lists and the morning jobs",
          ],
          notes: [
            "It won't let you remove the last admin.",
            "Who sees which client comes from the Master Sheet's Strategist column, copied every morning and on Refresh in Project Wiring. A strategist sees the clients the sheet names them on (both people on a shared row like Daniel/Tom); admins see everything.",
            "Services and hours come from the Marketing Services Tracking sheet, read once each morning. A client with no Package on the Master Sheet, or not on it at all, has its services turned off, unless it's being onboarded. A This looks wrong report closes on its own when the sheet's value changes.",
          ],
        },
        {
          href: "/coal-mines",
          label: "Coal Mines",
          adminOnly: true,
          purpose:
            "Everything that keeps watch, in one place: data health (scheduled syncs, broken logins and incomplete reads), routines that run on a schedule and keep a history, and canaries that run each time you open the page.",
          youCan: [
            "See how each scheduled sync last ran, which logins are broken, and any read that came back cut short; mark cut-short reads resolved",
            "Pick a routine or canary and see what it found",
            "Run a routine now, change its settings, and choose which clients it watches",
            "Mark a flagged thread done when it was handled outside Basecamp",
          ],
          notes: [
            "Canaries only report; they never change anything. Setting changes apply from the next run.",
            "Each data problem is emailed once. While a cut-short read is unresolved, client report and briefing exports are blocked so nothing goes out incomplete.",
          ],
        },
        {
          href: "/basecamp-projects",
          label: "Project Wiring",
          adminOnly: true,
          purpose: "Connect each client to the right Basecamp project.",
          youCan: [
            "Fix tracked clients that aren't linked to a project",
            "Unlink clients that share a project",
            "Link, import, ignore or restore projects with no client",
          ],
          notes: [
            "A client that isn't linked to a project is invisible to the thread monitor, not just quiet.",
            "Importing a near-duplicate creates a second record for the same practice; link to the existing client instead.",
          ],
        },
      ],
    },
  ],
};
