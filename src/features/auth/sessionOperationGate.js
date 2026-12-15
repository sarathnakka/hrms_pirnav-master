export function createSessionOperationGate() {
  let revision = 0;

  return {
    begin() {
      revision += 1;
      return revision;
    },
    current() {
      return revision;
    },
    isCurrent(operationId) {
      return operationId === revision;
    },
  };
}
