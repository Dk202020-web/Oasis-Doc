export function isRequirementVisible(requirement, requirements, values) {
  if (!requirement?.show_if) return true
  const dependency = requirements.find((field) => field.key === requirement.show_if.key)
  return Boolean(dependency && values?.[dependency.id] === requirement.show_if.equals)
}

export function getVisibleRequirements(requirements, values) {
  return (requirements || []).filter((requirement) => isRequirementVisible(requirement, requirements || [], values || {}))
}
