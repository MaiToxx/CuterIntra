/**
 * Extras tab of the settings hub: optional add-ons, each one a feature card
 * with its switch and, for some, a sub-switch.
 */
import type { HubSettingDef } from "../hubSettings.data.ts";
import { AUTH_MODE } from "../../../core/worker.ts";

/**
 * The roulette card reads its numbers from the worker in oauth mode, but in
 * intra mode from the Intra v2 pages with the student's own cookies
 * (profile-stats-intra.ts): there it runs signed out, so the hub must not
 * lock its switches.
 */
const ROULETTE_NEEDS_CLOUD = AUTH_MODE !== "intra";

export const EXTRAS_SETTINGS: readonly HubSettingDef[] = [
  {
    feature: "extras",
    label: "",
    kind: "feature-cards",
    fullWidth: true,
    options: [
      {
        label: "Subject tracker",
        value: "SUBJECT_TRACKER_ENABLED",
        color: "warning",
        big: true,
        desc: "Shows a badge on project pages when a subject has been updated, using update data shared by the community.",
        subToggle: {
          label: "Share with the community",
          value: "SUBJECT_TRACKER_SEND_DATA",
          requiresCloud: true,
          desc: "Send subject links so everyone sees when subjects are updated - and you benefit from updates others have spotted. Needs the cloud account.",
        },
      },
      {
        label: "Friends widget",
        value: "SHOW_FRIENDS_WIDGET",
        color: "success",
        big: true,
        desc: "Adds the friends button and widget to your profile page.",
        subToggle: {
          label: "Show custom avatars in friends",
          value: "SHOW_CUSTOM_AVATARS_IN_FRIENDS",
          desc: "When available, displays friends custom profile pictures instead of 42 avatars.",
          dependsOn: "SHOW_FRIENDS_WIDGET",
        },
      },
      {
        label: "Pending evaluations",
        value: "PROFILE_SHOW_EVALUATIONS",
        color: "primary",
        big: true,
        desc: "Organizes the pending evaluations card into Evaluator and Evaluated sections.",
      },
      {
        label: "Campus card",
        value: "PROFILE_SHOW_CAMPUS",
        color: "success",
        big: true,
        desc: "Adds a card to your dashboard with your next exam and, when signed in, your coalition standings and correction points over time.",
      },
      {
        label: "Blackhole date",
        value: "PROFILE_SHOW_BLACKHOLE",
        color: "error",
        big: true,
        desc: "Shows the days left before your blackhole under the Pace ring of your dashboard, which the Intra no longer shows to students on the Pace system. Needs the cloud account.",
        requiresCloud: true,
      },
      {
        label: "Who's going",
        value: "PROFILE_SHOW_EVENT_ATTENDEES",
        color: "secondary",
        big: true,
        desc: "Adds a link to each event of your Agenda, and a list on the page of an event, showing who is registered, your friends first. Needs the cloud account.",
        requiresCloud: true,
      },
      {
        label: "TIG reminders",
        value: "CALENDAR_SHOW_TIG",
        color: "warning",
        big: true,
        desc: "Adds a + TIG button to your logtime calendar and an Add a TIG link to your Agenda. A TIG you add shows above your events and on your logtime calendar, and goes to your calendar link if you have one.",
      },
      {
        label: "Thursday Roulette",
        value: "PROFILE_SHOW_ROULETTE",
        color: "info",
        big: true,
        desc: "Adds a card with roulette wins, points, and next draw countdown.",
        requiresCloud: ROULETTE_NEEDS_CLOUD,
        subToggle: {
          label: "Show roulette history",
          value: "PROFILE_SHOW_ROULETTE_HISTORY",
          desc: "Displays the full timeline of past roulette wins inside the card.",
          dependsOn: "PROFILE_SHOW_ROULETTE",
          requiresCloud: ROULETTE_NEEDS_CLOUD,
        },
      },
      {
        label: "Project page helpers",
        value: "PROJECT_PAGE_HELPERS",
        color: "warning",
        big: true,
        desc: "Experimental. On projects.intra.42.fr (a project, its teams and their evaluations, the feedbacks list): moulinette results as chips with the failures grouped by reason, the evaluators and their marks in each team's header, tidier evaluation feedback, summary and skills as chips. Only reads the page you have open.",
      },
    ],
  },
];
