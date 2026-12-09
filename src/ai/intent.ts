// Whole-request intent cues shared by the router (model/tool choice) and the local practice parser.
// A request to be taught, or to be asked something first, is conversation: it must never be mistaken for "give me N questions".
export const TEACH = /^\s*(?:please\s+)?(?:teach|explain|show me|walk me through|help me (?:understand|learn|get)|how (?:do|does|to|can)|i(?:'d| would) like to learn|i want to learn)\b/i;
export const ASK_FIRST = /\b(?:ask me|question me|check (?:what|how much) i know)\b|\bask\b[^.?!]{0,40}\bfirst\b|\bfirst\b[^.?!]{0,30}\bask\b|\bbefore (?:you )?(?:teach|start|begin|open|giving|show)\w*/i;
