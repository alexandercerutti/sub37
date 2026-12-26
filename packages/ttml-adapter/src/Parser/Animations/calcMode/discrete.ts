import { assertKeySplinesMissing, getFill, getRepeatCount } from "./factory.js";
import type { AnimationFactory, BaseAnimation } from "../../Scope/AnimationContainerContext.js";
import { getKeyTimes } from "../keyTimes/index.js";

export interface DiscreteAnimation extends BaseAnimation {
	calcMode: "discrete";
	keySplines: [];
}

/**
 * Discrete value will happen exclusively
 * when animation is defined through `<animate>`
 * tag. `<set>` won't have this, and it is
 * discrete by design.
 */
export function createDiscreteAnimation(animationFactory: AnimationFactory): DiscreteAnimation {
	assertKeySplinesMissing(animationFactory.tokenAttributes);

	return Object.create(animationFactory, {
		calcMode: {
			value: "discrete",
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
			value: [],
		},
	});
}
