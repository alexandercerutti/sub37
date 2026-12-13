// Made to be extended by the contexts
export interface ContextDictionary {
	[K: symbol]: Context<object>;
}

export interface Scope {
	parent: Scope | undefined;
	getAllContexts(): Context[];
	getContextByIdentifier<const ID extends keyof ContextDictionary>(
		identifier: ID,
	): ContextDictionary[ID] | undefined;
	addContexts(...contextFactories: ContextFactory[]): void;
}

export type ContextFactory<ContextObject extends Context = Context> = (
	scope: Scope,
) => ContextObject | null;

export interface Context<ParentType extends object = object, ArgsType = unknown> {
	readonly identifier: symbol;
	parent?: ParentType | undefined;
	get args(): ArgsType;
	[onMergeSymbol]?(incomingContext: Context): void;
	[onAttachedSymbol]?(): void;
}

export const onAttachedSymbol = Symbol("context.on.attached");
export const onMergeSymbol = Symbol("context.on.merge");

/**
 * A scope is associated to an element inside the
 * tree (a "span", "p", "div", "body" (global)).
 *
 * Therefore reading should be seen as you are reading
 * it by being one of its children.
 *
 * @param parent
 * @param contexts
 * @returns
 */

export function createScope(parent: Scope | undefined, ...contexts: ContextFactory[]): Scope {
	const contextsMap = new Map<symbol, Context>();

	function buildContexts(scope: Scope): Scope {
		if (parent) {
			const parentContexts = parent.getAllContexts();

			for (const context of parentContexts) {
				contextsMap.set(context.identifier, context);
			}
		}

		for (const contextMaker of contexts) {
			if (!contextMaker) {
				continue;
			}

			const context = contextMaker(scope);

			if (!context) {
				continue;
			}

			if (!contextsMap.has(context.identifier)) {
				contextsMap.set(context.identifier, context);

				if (typeof context[onAttachedSymbol] === "function") {
					context[onAttachedSymbol]();
				}

				continue;
			}

			const parentContext = parent?.getContextByIdentifier(context.identifier);
			const targetContext = contextsMap.get(context.identifier)!;

			if (parentContext) {
				if (parentContext !== targetContext) {
					if (typeof targetContext[onMergeSymbol] === "function") {
						targetContext[onMergeSymbol](context);
						continue;
					}
				}

				context.parent = parentContext;
				contextsMap.set(context.identifier, context);

				if (typeof context[onAttachedSymbol] === "function") {
					context[onAttachedSymbol]();
				}

				continue;
			}

			if (typeof targetContext[onMergeSymbol] === "function") {
				targetContext[onMergeSymbol](context);
				continue;
			}
		}

		return scope;
	}

	return buildContexts({
		get parent() {
			return parent;
		},
		getAllContexts(): Context[] {
			return Array.from(contextsMap, ([, context]) => context);
		},
		getContextByIdentifier<const ID extends keyof ContextDictionary>(
			identifier: ID,
		): ContextDictionary[ID] | undefined {
			return contextsMap.get(identifier) || undefined;
		},
		addContexts(...contextFactories: ContextFactory[]): void {
			for (const contextFactory of contextFactories) {
				if (!contextFactory) {
					continue;
				}

				const context = contextFactory(this);

				if (!context) {
					continue;
				}

				/**
				 * A scope automatically inherits all the contexts from the parents.
				 * Therefore, adding new ones has no view of if a context is owned or
				 * inherted. The risk here is merging with a context that inherited,
				 * changing existing contexts.
				 */

				const currentContextOfType = contextsMap.get(context.identifier);
				const parentContextOfType = parent?.getContextByIdentifier(context.identifier);
				const isContextInherited =
					Boolean(parentContextOfType) && currentContextOfType === parentContextOfType;

				if (currentContextOfType && !isContextInherited) {
					currentContextOfType[onMergeSymbol]?.(context);
					continue;
				}

				contextsMap.set(context.identifier, context);

				if (parentContextOfType) {
					context.parent = parentContextOfType;
				}

				if (typeof context[onAttachedSymbol] === "function") {
					context[onAttachedSymbol]();
				}
			}
		},
	});
}

/**
 * When reading a context, this masks the parent property
 * with a getter, in order to prevent internal properties to
 * access it.
 *
 * @param context
 * @returns
 */

export function isolateContext<CT extends Context>(
	context: CT | undefined,
): (Omit<CT, "parent"> & { parent: undefined }) | undefined {
	if (!context) {
		return undefined;
	}

	return Object.create(context, {
		parent: {
			get() {
				return undefined;
			},
		},
	});
}
