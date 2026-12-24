// Issue a development token: npm run token -- asha
import { config } from "./config.js";
import { signToken } from "./auth.js";

console.log(signToken(process.argv[2] ?? config.customerId));
