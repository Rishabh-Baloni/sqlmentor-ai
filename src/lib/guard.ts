/**
 * The checker (deterministic evaluator) decides correctness; the model only explains. If a reply to a WRONG submission
 * claims the answer is right, the UI says so plainly and offers another explanation instead of trusting the claim.
 */
const CLAIMS = [
  /\b(?:your|the) (?:query|answer|solution|sql|code)\b[^.!?\n]{0,30}\b(?:is|looks|was|seems)\b[^.!?\n]{0,12}\b(?:correct|right|perfect|good|fine|valid)\b/i,
  /\b(?:that'?s|that is|this is|it'?s|it is) (?:correct|right|perfect|spot on|exactly right)\b/i,
  /\b(?:well done|nice work|great job|you (?:got|nailed|solved) it|congrat\w*)\b/i,
  /\bthe checker (?:is|was) (?:wrong|mistaken)\b/i,
];
const NEGATED = /\b(?:not|isn'?t|aren'?t|wasn'?t|n'?t|almost|nearly|close|yet|except|but)\b/i;

export function contradictsChecker(text: string): boolean {
  return text.split(/(?<=[.!?\n])\s+/).some((s) => CLAIMS.some((re) => re.test(s)) && !NEGATED.test(s));
}
