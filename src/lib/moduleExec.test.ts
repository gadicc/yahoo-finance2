import {
  createTestYahooFinance,
  describe,
  expect,
  it,
  setupCache,
} from "../../tests/common.ts";
import { spy } from "../../tests/helpers/mock.ts";

import search from "../modules/search.ts";
import chart from "../modules/chart.ts";
import { YahooFinance as Client } from "../createYahooFinance.ts";
import { FailedYahooValidationError, InvalidOptionsError } from "./errors.ts";
import type { JSONSchema } from "./validate/index.ts";
import type { ModuleContext } from "./moduleExec.ts";
import type { ModuleThis } from "./moduleCommon.ts";

const YahooFinance = createTestYahooFinance({ modules: { search, chart } });
const yf = new YahooFinance({ validation: { logErrors: false } });

// Check the receiver separately from the public module overloads.
function checkModuleContext(
  context: ModuleContext,
  request: Parameters<ModuleContext["_moduleExec"]>[0],
) {
  const result = context._moduleExec(request);
  // @ts-expect-error Results need narrowing at the module boundary.
  const unverified: Promise<string> = result;
  // @ts-expect-error Built-in modules must specify a result schema.
  context._moduleExec({ moduleName: "search", query: request.query });
  // @ts-expect-error A client may only have a subset of modules.
  context.chart("AAPL");
  return unverified;
}
void checkModuleContext;

function createNewLogger() {
  return {
    info: spy(),
    warn: spy(),
    error: spy(),
    debug: spy(),
    dir: spy(),
  };
}

describe("moduleExec", () => {
  setupCache();

  it("keeps public module overloads compatible with a custom executor", async () => {
    const receiver = {
      search,
      _moduleExec: async () => ({ quotes: [] }),
    } satisfies ModuleThis;
    await expect(receiver.search("AAPL")).resolves.toEqual({ quotes: [] });
  });

  describe("assertSymbol", () => {
    const periodOpts = {
      period1: new Date("2022-02-22"),
      period2: new Date("2022-02-23"),
    };

    it("accepts a string", async (t, onFinish) => {
      const devel = { id: "chart-AAPL", t, onFinish };
      await expect(
        yf.chart("AAPL", periodOpts, { devel }),
      ).resolves.toBeDefined();
    });

    it("throws otherwise", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- This negative test deliberately passes input outside the public typed contract.
      const yfc = (symbol: any) => yf.chart(symbol, periodOpts);
      await expect(yfc(["AAPL"])).rejects.toThrow(/string symbol/);
    });
  });

  describe("options validation", () => {
    it("throws InvalidOptions on invalid options", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- This negative test deliberately passes input outside the public typed contract.
      const rwo = (options: any) => yf.search("symbol", options);
      await expect(rwo({ invalid: true })).rejects.toThrow(InvalidOptionsError);
    });

    it("does not throw InvalidOptions on invalid options with validateOptions = false", async (t, onFinish) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- This negative test deliberately passes input outside the public typed contract.
      const rwo = (options: any) =>
        yf.search("symbol", options, {
          validateOptions: false,
          devel: { id: "search-invalid-opts", t, onFinish },
        });
      await expect(rwo({ invalid: true })).resolves.toBeDefined();
    });

    it("accepts empty queryOptions", async (t, onFinish) => {
      const devel = { id: "search-AAPL", t, onFinish };
      await expect(
        yf.search("AAPL", undefined, { devel }),
      ).resolves.toBeDefined();
    });

    it("logs errors on invalid options when logOptionsErrors = true", async () => {
      const logger = createNewLogger();
      const yf = new YahooFinance({
        logger,
        validation: { logOptionsErrors: true },
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- This negative test deliberately passes input outside the public typed contract.
      const rwo = (options: any) => yf.search("symbol", options);
      await expect(rwo({ invalid: true })).rejects.toThrow(InvalidOptionsError);
      expect(
        logger.info.calls.length +
          logger.error.calls.length +
          logger.dir.calls.length,
      ).toBeGreaterThan(1);
    });

    it("does not log errors on invalid options when logOptionsErrors = false", async () => {
      const logger = createNewLogger();
      const yf = new YahooFinance({
        logger,
        validation: { logOptionsErrors: false },
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- This negative test deliberately passes input outside the public typed contract.
      const rwo = (options: any) => yf.search("symbol", options);
      await expect(rwo({ invalid: true })).rejects.toThrow(InvalidOptionsError);
      expect(
        logger.info.calls.length +
          logger.error.calls.length +
          logger.dir.calls.length,
      ).toBe(0);
    });
  });

  describe("result validation", () => {
    it("keeps strict result checks out of shared schemas and query validation", async () => {
      const definitions = {
        QueryOptions: {
          type: "object",
          properties: { filter: { $ref: "#/definitions/Row" } },
        },
        Response: {
          type: "object",
          properties: { row: { $ref: "#/definitions/Row" } },
        },
        Row: { type: "object", additionalProperties: {} },
      } satisfies NonNullable<JSONSchema["definitions"]>;
      const request = {
        moduleName: "example",
        query: {
          url: "https://example.invalid",
          definitions,
          schemaKey: "#/definitions/QueryOptions",
          defaults: {},
          overrides: {},
          needsCrumb: false,
        },
        result: { definitions, schemaKey: "#/definitions/Response" },
      };
      const normal = new Client({ validation: { logOptionsErrors: false } });
      const strict = new Client({
        validation: { allowAdditionalProps: false, logErrors: false },
      });
      const data = { row: { extra: 1 } };
      normal._fetch = strict._fetch = async () => data;
      const withFilter = {
        ...request,
        query: { ...request.query, overrides: { filter: data.row } },
      };
      await expect(normal._moduleExec(withFilter)).resolves.toEqual(data);
      await expect(strict._moduleExec(request)).rejects.toThrow(
        FailedYahooValidationError,
      );
      await expect(normal._moduleExec(withFilter)).resolves.toEqual(data);
      await expect(strict._moduleExec(withFilter)).rejects.toThrow(
        FailedYahooValidationError,
      );
      expect(definitions.Row.additionalProperties).toEqual({});
      expect(definitions.Response).not.toHaveProperty("additionalProperties");
    });

    it("throws on unexpected input", async (t, onFinish) => {
      const devel = { id: "search-badResult.fake", t, onFinish };
      await expect(yf.search("AAPL", {}, { devel })).rejects.toThrow(
        /Failed Yahoo Schema/,
      );
    });

    it("throws on unexpected input with {validateResult: true}", async (t, onFinish) => {
      const devel = { id: "search-badResult.fake", t, onFinish };
      await expect(
        yf.search("AAPL", {}, { devel, validateResult: true }),
      ).rejects.toThrow(/Failed Yahoo Schema/);
    });

    it("dont throw or log on unexpected input with {validateResult: false}", async (t, onFinish) => {
      const logger = createNewLogger();
      const yf = new YahooFinance({
        logger,
        validation: { logErrors: false },
      });
      await expect(
        yf.search(
          "AAPL",
          {},
          {
            devel: { id: "search-badResult.fake", t, onFinish },
            validateResult: false,
          },
        ),
      ).resolves.toBeDefined();

      // expect(logger.info).not.toHaveBeenCalled();
      // expect(logger.error).not.toHaveBeenCalled();
      // expect(logger.dir).not.toHaveBeenCalled();
      expect(
        logger.info.calls.length +
          logger.error.calls.length +
          logger.dir.calls.length,
      ).toBe(0);
    });
  });
});
