/** A Groq key looks like gsk_… ; anything else is rejected without echoing it. */
export const KEY_FORMAT = /^gsk_[A-Za-z0-9]{20,200}$/;
export const KEY_HEADER = 'x-groq-key';
