import { describe, expect, it, spyLogger } from "../../tests/common.ts";
import { stub } from "../../tests/helpers/mock.ts";
import pkg from "../../deno.json" with { type: "json" };
import { _clearCache } from "./versions.ts";

import validateAndCoerceTypes, {
  strictResultDefinitions,
} from "./validateAndCoerceTypes.ts";
import type { ValidateParams } from "./validateAndCoerceTypes.ts";
import { InvalidOptionsError } from "./errors.ts";
import type { FailedYahooValidationError } from "./errors.ts";
import type { JSONSchema } from "./validate/index.ts";

it("only tightens open result definitions, even with frozen shared schemas", () => {
  const inline = { type: "object" } as const;
  const shared = Object.freeze({
    Row: Object.freeze({ type: "object", properties: { inline } }),
    QueryOptions: { type: "object" },
    Dictionary: { type: "object", additionalProperties: { type: "number" } },
    Open: { type: "object", additionalProperties: true },
  } satisfies NonNullable<JSONSchema["definitions"]>);
  const strict = strictResultDefinitions(shared);
  expect(strictResultDefinitions(shared)).toBe(strict);
  expect(strict.Row).toEqual({
    type: "object",
    properties: { inline },
    additionalProperties: false,
  });
  expect(strict.QueryOptions).toBe(shared.QueryOptions);
  expect(strict.Dictionary).toBe(shared.Dictionary);
  expect(strict.Open).toBe(shared.Open);
});

const schema: JSONSchema = {
  $id: "testSchema",
  $schema: "http://json-schema.org/draft-07/schema#",
  properties: {
    date: { type: "string", format: "date-time" },
    dateNull: { type: ["null", "string"], format: "date-time" },
    dateInMs: { $ref: "#/definitions/DateInMs" },
    twoNumberRange: { $ref: "#/definitions/TwoNumberRange" },
    number: { type: "number" },
    numberNull: { type: ["number", "null"] },
    requiredRequired: {
      type: "object",
      properties: { required: { type: "boolean" } },
      required: ["required"],
    },
    noAdditional: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
    refArray: {
      type: "array",
      items: { $ref: "#/definitions/NoAdditional" },
    },
  },
  type: "object",
};

const definitions: Record<string, JSONSchema> = {
  TwoNumberRange: {
    type: "object",
    properties: {
      low: {
        type: "number",
      },
      high: {
        type: "number",
      },
    },
    required: ["low", "high"],
    additionalProperties: false,
  },
  DateInMs: {
    type: "string",
    format: "date-time",
  },
  NoAdditional: {
    type: "object",
    properties: {
      known: {
        type: "string",
      },
    },
    additionalProperties: false,
  },
};

const logger = spyLogger();

// Default.  Use to show (unexpected) errors during tests.
const defLogParams: ValidateParams = {
  source: "validateAndCoerceTypes.spec.js",
  // schemaKey: "testSchema",
  schemaOrSchemaKey: schema,
  //schemaKey: "#/definitions/QuoteSummaryResult",
  definitions,
  type: "result",
  object: {},
  options: {
    logErrors: true,
    logOptionsErrors: true,
  },
  logger,
  logObj: process.stdout.isTTY
    ? // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Validation logging deliberately accepts the unvalidated test payload.
      (obj: any, opts?: { depth?: number }) =>
        logger.dir(obj, { depth: opts?.depth ?? 4, colors: true })
    : // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Validation logging deliberately accepts the unvalidated test payload.
      (obj: any) => logger.info(JSON.stringify(obj, null, 2)),
  versionCheck: false,
};

// If we're purposefully testing failed validation, don't log it.
// i.e. Use to hide (expected) errors during tests.
const defNoLogParams = {
  ...defLogParams,
  options: {
    ...defLogParams.options,
    logErrors: false,
  },
};

describe("validateAndCoerceTypes", () => {
  it("rejects arrays and null even when an object has no required keys", () => {
    for (const noAdditional of [[], null]) {
      expect(() =>
        validateAndCoerceTypes({ ...defNoLogParams, object: { noAdditional } }),
      ).toThrow(/Failed Yahoo Schema/);
    }
  });

  describe("coersion", () => {
    describe("numbers", () => {
      it("passes regular numbers", () => {
        const object = { number: 2 };
        validateAndCoerceTypes({ ...defLogParams, object });
        expect(object.number).toBe(2);
      });

      it("corerces rawNumberObjs", () => {
        const object = { number: { raw: 0.006599537, fmt: "6.5%" } };
        validateAndCoerceTypes({ ...defLogParams, object });
        expect(object.number).toBe(0.006599537);
      });

      it("passes if data is null and type IS number|null", () => {
        const object = { numberNull: null };
        expect(() =>
          validateAndCoerceTypes({ ...defLogParams, object }),
        ).not.toThrow();
      });

      it("fails if data is null and type IS NOT number|null", () => {
        const object = { number: null };
        let error: FailedYahooValidationError | null = null;
        try {
          validateAndCoerceTypes({ ...defNoLogParams, object });
        } catch (e) {
          error = e as FailedYahooValidationError;
        }
        expect(error).toBeDefined();
        expect(error!.errors![0].message).toMatch(/Expected a number/);
      });

      it("passes and coerces {} to null if type IS number|null", () => {
        const object = { numberNull: {} };
        expect(() =>
          validateAndCoerceTypes({ ...defLogParams, object }),
        ).not.toThrow();
        expect(object.numberNull).toBe(null);
      });

      it("fails when receiving {} if type IS NOT number|null", () => {
        const object = { number: {} };
        let error: FailedYahooValidationError | null = null;
        try {
          validateAndCoerceTypes({ ...defNoLogParams, object });
        } catch (e) {
          error = e as FailedYahooValidationError;
        }
        expect(error).toBeDefined();
        expect(error!.errors![0].message).toMatch(/number \| null/);
      });

      it("fails if data is not a number nor object", () => {
        const object = { number: true };
        expect(() =>
          validateAndCoerceTypes({ ...defNoLogParams, object }),
        ).toThrow(/Failed Yahoo Schema/);
      });

      it("fails if data.raw is not a number", () => {
        const object = { number: { raw: "a string" } };
        expect(() =>
          validateAndCoerceTypes({ ...defNoLogParams, object }),
        ).toThrow(/Failed Yahoo Schema/);
      });

      it("fails if string returns a NaN", () => {
        const object = { number: "not-a-number" };
        expect(() =>
          validateAndCoerceTypes({ ...defNoLogParams, object }),
        ).toThrow(/Failed Yahoo Schema/);
      });
    });

    describe("dates", () => {
      it("coerces rawNumberObjs", () => {
        const dateInMs = 1612313997;
        const object = { date: { raw: dateInMs } };
        validateAndCoerceTypes({ ...defLogParams, object });
        expect(object.date).toBeInstanceOf(Date);
        // @ts-expect-error: test code
        expect(object.date.getTime()).toBe(dateInMs * 1000);
      });

      it("coerces epochs", () => {
        const dateInMs = 1612313997;
        const object = { date: dateInMs };
        validateAndCoerceTypes({ ...defLogParams, object });
        // @ts-expect-error: test code
        expect(object.date.getTime()).toBe(new Date(dateInMs * 1000).getTime());
      });

      it("coerces recognizable date string", () => {
        const dateStr = "2021-02-02T21:00:01.000Z";
        const object = { date: dateStr };
        validateAndCoerceTypes({ ...defLogParams, object });
        // @ts-expect-error: test code
        expect(object.date.getTime()).toBe(new Date(dateStr).getTime());
      });

      it("throws on non-matching strings", () => {
        const object = { date: "clearly not a date" };
        expect(() =>
          validateAndCoerceTypes({ ...defNoLogParams, object }),
        ).toThrow(/Failed Yahoo Schema/);
      });

      it("passes through Date objects", () => {
        const date = new Date();
        const object = { date };
        validateAndCoerceTypes({ ...defLogParams, object });
        expect(object.date).toBe(date);
      });

      it("passes if data is null and type IS date|null", () => {
        const object = { dateNull: null };
        expect(() =>
          validateAndCoerceTypes({ ...defLogParams, object }),
        ).not.toThrow();
      });

      it("fails if data is null and type IS NOT date|null", () => {
        const object = { date: null };
        let error: FailedYahooValidationError | null = null;
        try {
          validateAndCoerceTypes({ ...defNoLogParams, object });
        } catch (e) {
          error = e as FailedYahooValidationError;
        }
        expect(error).toBeDefined();
        expect(error!.errors![0].message).toMatch(/Expecting date/);
      });

      it("passes and coerces {} to null if type IS Date|null", () => {
        const object = { dateNull: {} };
        expect(() =>
          validateAndCoerceTypes({ ...defLogParams, object }),
        ).not.toThrow();
        expect(object.dateNull).toBe(null);
      });

      it("fails when receiving {} if type IS NOT date|null", () => {
        const object = { date: {} };
        let error: FailedYahooValidationError | null = null;
        try {
          validateAndCoerceTypes({ ...defNoLogParams, object });
        } catch (e) {
          error = e as FailedYahooValidationError;
        }
        expect(error).toBeDefined();
        expect(error!.errors![0].message).toMatch(/date \| null/);
      });
    });

    describe("DateInMs", () => {
      it("keeps bare and wrapped millisecond timestamps in the same units", () => {
        for (const ms of [0, 917015400123]) {
          for (const value of [ms, { raw: ms }]) {
            const object: { dateInMs: unknown } = { dateInMs: value };
            validateAndCoerceTypes({ ...defLogParams, object });
            expect(object.dateInMs).toBeInstanceOf(Date);
            expect(object.dateInMs).toEqual(new Date(ms));
          }
        }
      });
    });

    describe("TwoNumberRange", () => {
      it("works with valid input", () => {
        const object = { twoNumberRange: "541.867 - 549.19" };
        validateAndCoerceTypes({ ...defLogParams, object });
        expect(object.twoNumberRange).toMatchObject({
          low: 541.867,
          high: 549.19,
        });
      });

      it("throws on invalid input", () => {
        const object = { twoNumberRange: "X - 549.19" };
        expect(() =>
          validateAndCoerceTypes({ ...defNoLogParams, object }),
        ).toThrow(/^Failed Yahoo/);
      });

      it("throws no matching type on weird input", () => {
        const object = { twoNumberRange: 12 };
        expect(() =>
          validateAndCoerceTypes({ ...defNoLogParams, object }),
        ).toThrow(/^Failed Yahoo/);
      });
    });

    describe("failures", () => {
      it("fails on invalid options usage", () => {
        const options = { period1: true };

        expect(() =>
          validateAndCoerceTypes({
            ...defNoLogParams,
            object: options,
            type: "options",
            schemaOrSchemaKey: {
              type: "object",
              properties: {
                period1: { type: "string" },
              },
            },
            source: "historical-in-validate.spec",
            options: { ...defNoLogParams.options, logOptionsErrors: false },
          }),
        ).toThrow(InvalidOptionsError);
      });

      it("fails on error", () => {
        const object = { date: { weird: 123 } };
        let error: FailedYahooValidationError | null = null;
        try {
          validateAndCoerceTypes({ ...defNoLogParams, object });
        } catch (e) {
          error = e as FailedYahooValidationError;
        }

        expect(error).toBeDefined();

        if (!error) return;
        expect(error.message).toMatch(/Failed Yahoo Schema/);

        const error0 = error.errors![0];
        expect(error0).toBeDefined();
        // expect(error0.keyword).toBe("yahooFinanceType");
        expect(error0.message).toBe("Expecting date'ish");
        expect(error0.params).toBeDefined();
        expect(error0.instancePath).toBe("/date");

        if (!error0.params) return;
        // expect(error0.params.schema).toBe("date");
        // expect(error0.params.data).toBe(object.date);
        expect(error0.params).toMatchObject({
          schema: { type: "string", format: "date-time" },
        });
      });

      it("fails on invalid schema key", () => {
        expect(() =>
          validateAndCoerceTypes({
            ...defNoLogParams,
            schemaOrSchemaKey: "SOME_MISSING_KEY",
          }),
        ).toThrow(/No such schema/);
      });

      /*
      // i.e. on output not from bin/modify-schema
      it('fails when yahooFinanceType is not "date"|"number"', () => {
        const schema = { yahooFinanceType: "impossible" };
        // const validate = ajv.compile(schema);
        // expect(() => validate({})).toThrow(/No such yahooFinanceType/);
        const errors = validate({}, schema);
        expect(errors[0].message).toMatch(/yahooFinanceType: no matching type/);
      });
      */

      it("logs errors when logErrors=true", () => {
        const logger = spyLogger();
        const object = { requiredRequired: {} };
        expect(() =>
          validateAndCoerceTypes({
            ...defLogParams,
            object,
            logger,
          }),
        ).toThrow("Failed Yahoo Schema validation");

        // expect(logger.error).toHaveBeenCalled();
        expect(logger.error.calls.length).toBeGreaterThan(0);
      });

      it.each(["0.0.1", "3.0.0"])(
        "checks the registry only for published version '%s'",
        async (version) => {
          const originalVersion = pkg.version;
          const logger = spyLogger();
          using fetch = stub(globalThis, "fetch", () =>
            Promise.resolve(Response.json({ version: "3.1.0" })),
          );
          _clearCache();
          pkg.version = version;

          try {
            expect(() =>
              validateAndCoerceTypes({
                ...defLogParams,
                object: { requiredRequired: {} },
                logger,
                logObj: logger.dir,
                versionCheck: true,
              }),
            ).toThrow("Failed Yahoo Schema validation");

            // Let the asynchronous version-check logging finish.
            await new Promise((resolve) => setTimeout(resolve, 0));

            const isDevelopment = version === "0.0.1";
            expect(fetch.calls.length).toBe(isDevelopment ? 0 : 1);
            expect(logger.info.calls.length).toBe(isDevelopment ? 0 : 1);
            if (!isDevelopment) {
              expect(logger.info.calls[0].args[0]).toMatch(
                /version out of date: 3\.0\.0 < 3\.1\.0/,
              );
            }
          } finally {
            pkg.version = originalVersion;
            _clearCache();
          }
        },
      );

      it("does not log errors when logErrors=false", () => {
        const logger = spyLogger();
        const object = { requiredRequired: {} };
        expect(() =>
          validateAndCoerceTypes({
            ...defNoLogParams,
            object,
            logger,
          }),
        ).toThrow("Failed Yahoo Schema validation");

        /*
        expect(logger.log).not.toHaveBeenCalled();
        expect(logger.error).not.toHaveBeenCalled();
        expect(logger.dir).not.toHaveBeenCalled();
        */
        expect(logger.info.calls.length).toBe(0);
        expect(logger.error.calls.length).toBe(0);
      });

      it("returns results/errors in error object", () => {
        const object = { noAdditional: { additional: true } };

        let error: FailedYahooValidationError | null = null;
        try {
          validateAndCoerceTypes({
            ...defNoLogParams,
            object,
          });
        } catch (e) {
          error = e as FailedYahooValidationError;
        }

        expect(error).toBeDefined();
        expect(error!.message).toMatch(/Failed Yahoo/);
        expect(error!.result).toBe(object);
        expect(error!.errors).toBeType("array");
      });

      it("allows additional result properties when configured", () => {
        const object = {
          noAdditional: { additional: true },
          refArray: [{ known: "ok", additional: true }],
        };

        expect(() =>
          validateAndCoerceTypes({
            ...defNoLogParams,
            object,
            options: {
              ...defNoLogParams.options,
              allowAdditionalProps: true,
            },
          }),
        ).not.toThrow();
      });

      it("keeps options additional properties strict", () => {
        const object = { noAdditional: { additional: true } };

        expect(() =>
          validateAndCoerceTypes({
            ...defNoLogParams,
            object,
            type: "options",
            options: {
              ...defNoLogParams.options,
              allowAdditionalProps: true,
              logOptionsErrors: false,
            },
          }),
        ).toThrow(InvalidOptionsError);
      });

      it("reports schema paths through references", () => {
        const object = { refArray: [{ known: "ok", additional: true }] };

        let error: FailedYahooValidationError | null = null;
        try {
          validateAndCoerceTypes({
            ...defNoLogParams,
            object,
          });
        } catch (e) {
          error = e as FailedYahooValidationError;
        }

        expect(error).toBeDefined();
        expect(error!.errors![0].schemaPath).toBe(
          "#/definitions/NoAdditional/additionalProperties",
        );
        expect(error!.errors![0].instancePath).toBe("/refArray/0");
      });

      it("returns ref to problem data in error object", () => {
        const object = { noAdditional: { additional: true }, number: "str" };

        let error: FailedYahooValidationError | null = null;
        try {
          validateAndCoerceTypes({
            ...defNoLogParams,
            object,
          });
        } catch (e) {
          error = e as FailedYahooValidationError;
        }

        expect(error).toBeDefined();
        expect(error!.message).toMatch(/Failed Yahoo/);

        let e = error!.errors![0];
        expect(e.params).toMatchObject({
          // data: "str",
          schema: { type: "number" },
        });
        expect(e.instancePath).toBe("/number");
        expect(e.data).toBe("str");

        e = error!.errors![1];
        expect(e.instancePath).toBe("/noAdditional");
        expect(e.params).toMatchObject({
          // additionalProperty: "additional",
          additionalProperties: { additional: true },
        });
        // expect(e.data).toBe(object.noAdditional);
      });
    });
  });
});
