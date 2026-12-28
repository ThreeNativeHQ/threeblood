export interface IStressOptions {
  readonly mode: string;
  readonly view: string;
  readonly freeze: number;
  readonly crowd: boolean;
  readonly shadows: boolean;
  readonly antialias: boolean;
  /** false redraws every shadow map each frame, as the other engines do. */
  readonly shadowCache: boolean;
  readonly settle: number;
  readonly profile: number;
  readonly uncapped: boolean;
}

type ReadStressValue = (name: string) => string | undefined;

const off = (value: string | undefined): boolean => value !== "0" && value !== "false";
const numberOr = (value: string | undefined, fallback: number): number => {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/** Parse the gate arm variables. Launchers map STRESS_* to these names (`stressMode` -> TN_DEBUG_STRESS_MODE or ?stressMode=). */
export function parseStressOptions(read: ReadStressValue): IStressOptions {
  return {
    mode: read("stressMode") ?? "",
    view: read("stressView") ?? "orbit",
    freeze: numberOr(read("stressFreeze"), 10),
    crowd: off(read("stressCrowd")),
    shadows: off(read("stressShadows")),
    antialias: off(read("stressAa")),
    shadowCache: off(read("stressShadowCache")),
    settle: numberOr(read("stressSettle"), 60),
    profile: numberOr(read("stressProfile"), 15),
    uncapped: read("stressUncapped") === "1" || read("stressUncapped") === "true",
  };
}
