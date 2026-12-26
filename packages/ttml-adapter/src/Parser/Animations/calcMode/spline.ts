import { getFill, getRepeatCount } from "./factory.js";
import type { Spline } from "../keySplines/index.js";
import { getKeySplines } from "../keySplines/index.js";
import type { AnimationFactory, BaseAnimation } from "../../Scope/AnimationContainerContext.js";
import { KeySplinesRequiredError } from "../keySplines/KeySplinesRequiredError.js";
import { getKeyTimes } from "../keyTimes/index.js";

export interface SplineAnimation extends BaseAnimation {
	calcMode: "spline";
	keySplines: Spline[];
}

export function createSplineAnimation(animationFactory: AnimationFactory): SplineAnimation {
	assertKeySplineRequired(animationFactory.tokenAttributes);

	const rawKeysplines = animationFactory.tokenAttributes["keySplines"];
	const keyTimes = getKeyTimes(animationFactory.tokenAttributes["keyTimes"]);

	return Object.create(animationFactory, {
		calcMode: {
			value: "spline",
		},
		keyTimes: {
			value: keyTimes,
			writable: true,
		},
		repeatCount: {
			value: getRepeatCount(animationFactory.tokenAttributes["repeatCount"]),
		},
		fill: {
			value: getFill(animationFactory.tokenAttributes["fill"]),
		},
		keySplines: {
			get(this: SplineAnimation) {
				return getKeySplines(rawKeysplines, this.keyTimes);
			},
		},
	});
}

function assertKeySplineRequired(
	attributes: Record<string, string>,
): asserts attributes is Record<string, string> & { keySplines: string } {
	if (!("keySplines" in attributes)) {
		throw new KeySplinesRequiredError();
	}
}
