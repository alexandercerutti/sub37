import type { AnimationFactory, BaseAnimation } from "../../Scope/AnimationContainerContext.js";
import type { Spline } from "../keySplines/index.js";
import { assertKeySplinesMissing, getFill, getRepeatCount } from "./factory.js";
import { KeyTimesPacedNotAllowedError } from "../keyTimes/KeyTimesNotAllowedError.js";

/**
 * keySplines in a paced animation are just a linear sequence of numbers
 * to be remapped to a cubic-bezier function, which is valid for linear animations as well.
 */
export interface PacedAnimation extends BaseAnimation {
	calcMode: "paced";
	keySplines: Spline[];
}

export function createPacedAnimation(animationFactory: AnimationFactory): PacedAnimation {
	assertKeySplinesMissing(animationFactory.tokenAttributes);
	assertKeyTimesMissing(animationFactory.tokenAttributes);

	return Object.create(animationFactory, {
		calcMode: {
			value: "paced",
		},

		/**
		 * Will get inferred later by the styles.
		 * This is the reason for the getter for keySplines.
		 */
		keyTimes: {
			value: [],
			writable: true,
		},
		repeatCount: {
			value: getRepeatCount(animationFactory.tokenAttributes["repeatCount"]),
		},
		fill: {
			value: getFill(animationFactory.tokenAttributes["fill"]),
		},
		keySplines: {
			get(this: PacedAnimation) {
				return this.keyTimes.map(() => [0, 0, 1, 1]) as Spline[];
			},
		},
	});
}

function assertKeyTimesMissing(
	attributes: Record<string, string>,
): asserts attributes is Record<string, string> & { keyTimes?: never } {
	if ("keyTimes" in attributes) {
		throw new KeyTimesPacedNotAllowedError();
	}
}
