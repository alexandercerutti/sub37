import type { AnimationFactory, BaseAnimation } from "../../Scope/AnimationContainerContext.js";
import type { Spline } from "../keySplines/index.js";
import { getKeyTimes } from "../keyTimes/index.js";
import { assertKeySplinesMissing, getFill, getRepeatCount } from "./factory.js";

/**
 * keySplines in a linear animation are just a linear sequence of numbers
 * to be remapped to a cubic-bezier function.
 */
export interface LinearAnimation extends BaseAnimation {
	calcMode: "linear";
	keySplines: Spline[];
}

export function createLinearAnimation(animationFactory: AnimationFactory): LinearAnimation {
	assertKeySplinesMissing(animationFactory.tokenAttributes);

	return Object.create(animationFactory, {
		calcMode: {
			value: "linear",
		},
		keyTimes: {
			value: getKeyTimes(animationFactory.tokenAttributes["keyTimes"]),
			writable: true,
		},
		repeatCount: {
			value: getRepeatCount(animationFactory.tokenAttributes["repeatCount"]),
		},
		fill: {
			value: getFill(animationFactory.tokenAttributes["fill"]),
		},
		keySplines: {
			get(this: LinearAnimation) {
				return this.keyTimes.map(() => [0, 0, 1, 1]) as Spline[];
			},
		},
	});
}
