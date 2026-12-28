import { Plugin } from "@opencode/plugin"

const skillID = "agent-self-improvement"

export default Plugin.define({
  id: "skill-lib.self-improvement",
  async setup(ctx) {
    const registration = await ctx.session.hook("prompt", (event) => {
      event.prompt.skills ??= []
      if (!event.prompt.skills.includes(skillID)) {
        event.prompt.skills.push(skillID)
      }
    })
    return () => registration.dispose()
  },
})
