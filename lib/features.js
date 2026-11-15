// Switches for portal sections that come and go with the committee's work.
//
// RFP Scoring: off between RFP processes. Hides the nav link, the home-page
// tile and the home-page scoring panel. /scoring itself, its data and the
// rubric are untouched, so the page still opens by direct URL (e.g. to review
// the Owner's Rep results). Turn back on for the Construction Manager RFP.
export const SHOW_RFP_SCORING = false;

// Forum Questions: the committee's view of questions the public submits on
// /forum. Shows the nav link and home-page tile while a forum is coming up;
// turn off afterward. The public form is opened and closed separately, from
// the Forum Questions page itself, with no deploy.
export const SHOW_FORUM = true;
