export const geminiAiConsentText =
  "To create suggestions, the text of the selected conversation is sent to Google's Gemini API. On the free tier, Google may use this content to improve its products. Do not use AI suggestions on private or sensitive conversations. Nothing is sent automatically. Your saved AI reply style preferences are also sent with the request.";

export function getAiConsentText(providerName: string) {
  if (providerName === "Google's Gemini API") return geminiAiConsentText;
  return `To create suggestions, the text of the selected conversation is sent to ${providerName}. Do not use AI suggestions on private or sensitive conversations. Nothing is sent automatically. Your saved AI reply style preferences are also sent with the request.`;
}
