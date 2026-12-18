import ai from "../gemini.js";
import { getMenuTool } from "./tools.js";
import { getMenu } from "./menu.js";

const question = process.argv[2] ||
  "What is the price of paneer tikka at Namaste Eats?";

// Step 1: Send question and tool declaration to Gemini
const response = await ai.models.generateContent({
  model: "gemini-3.5-flash-lite",
  contents: question,
  config: {
    systemInstruction:
      "You are a restaurant assistant for Namaste Eats. Use the available tools to answer menu questions.",
    tools: [
      {
        functionDeclarations: [getMenuTool],
      },
    ],
  },
});
console.log("Gemini response:", response);
// Step 2: Check whether Gemini requested a tool
const functionCall = response.functionCalls?.[0];

if (functionCall) {
  console.log("Tool requested:", functionCall.name);

  // Step 3: Execute your actual function
  let result;

  if (functionCall.name === "getMenu") {
    result = await getMenu();
  } else {
    throw new Error("Unknown tool: " + functionCall.name);
  }

  console.log("Tool result:", result);

  // Step 4: Send tool result back to Gemini
  const finalResponse = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: [
      { role: "user", parts: [{ text: question }] },
      response.candidates[0].content,
      {
        role: "user",
        parts: [
          {
            functionResponse: {
              name: functionCall.name,
              response: { result },
            },
          },
        ],
      },
    ],
    config: {
      systemInstruction:
        "You are a restaurant assistant for Namaste Eats. Answer using the tool results. Never invent prices.",
    },
  });

  // Step 5: Display final answer
  console.log("Gemini:", finalResponse.text);

console.log("Call ID:", functionCall?.id);
console.log("Function:", functionCall?.name);
console.log("Arguments:", functionCall?.args);
} else {
  console.log("Gemini:", response.text);
}
