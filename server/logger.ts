import pino from "pino";
import { redactSecrets } from "./security.js";

const isProduction = process.env.NODE_ENV === "production";

// Configure pino with multiple targets
const transport = pino.transport({
  targets: [
    {
      target: "pino/file",
      options: { destination: "./server.log", mkdir: true },
    },
    isProduction
      ? {
          target: "pino/file",
          options: { destination: 1 }, // stdout
        }
      : {
          target: "pino-pretty",
          options: {
            colorize: true,
            destination: 1, // stdout
          },
        },
  ],
});

export const logger = pino(
  {
    level: process.env.LOG_LEVEL || (isProduction ? "info" : "debug"),
    timestamp: pino.stdTimeFunctions.isoTime,
    base: undefined,
    hooks: {
      logMethod(args, method) {
        const redactedArgs = args.map((arg) => redactSecrets(arg)) as Parameters<typeof method>;
        method.apply(this, redactedArgs);
      },
    },
  },
  transport
);

// Create child loggers for different modules
export const igdbLogger = logger.child({ module: "igdb" });
export const routesLogger = logger.child({ module: "routes" });
export const expressLogger = logger.child({ module: "express" });
export const downloadersLogger = logger.child({ module: "downloaders" });
export const torznabLogger = logger.child({ module: "torznab" });
export const searchLogger = logger.child({ module: "search" });
