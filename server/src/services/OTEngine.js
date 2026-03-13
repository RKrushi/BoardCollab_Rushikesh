/**
 * Operational Transformation (OT) Engine for BoardCollab
 * 
 * Implements a simplified OT approach for canvas operations:
 * - Operations have a type: 'add', 'update', 'delete', 'move', 'clear'
 * - Each operation carries a clientVersion (what the client last saw)
 * - Server transforms incoming operations against concurrent ops
 * 
 * Key OT properties:
 * 1. Convergence: All clients reach the same final state
 * 2. Causality preservation: Order of non-concurrent ops maintained
 * 3. Intention preservation: Each op achieves its intended effect
 */

class OTEngine {
  /**
   * Transform an incoming client operation against a list of server operations
   * that the client has not yet seen (concurrent operations).
   * 
   * @param {Object} clientOp - Operation from client
   * @param {Array} serverOps - Ops applied on server since clientVersion
   * @returns {Object} Transformed operation safe to apply
   */
  static transform(clientOp, serverOps = []) {
    let transformed = { ...clientOp };

    for (const serverOp of serverOps) {
      transformed = OTEngine.transformPair(transformed, serverOp);
    }

    return transformed;
  }

  /**
   * Transform clientOp against a single concurrent serverOp.
   */
  static transformPair(clientOp, serverOp) {
    // If they affect different elements, no conflict
    if (clientOp.elementId && serverOp.elementId && clientOp.elementId !== serverOp.elementId) {
      return clientOp;
    }

    switch (serverOp.type) {
      case 'add':
        return OTEngine.transformAgainstAdd(clientOp, serverOp);
      case 'delete':
        return OTEngine.transformAgainstDelete(clientOp, serverOp);
      case 'update':
        return OTEngine.transformAgainstUpdate(clientOp, serverOp);
      case 'move':
        return OTEngine.transformAgainstMove(clientOp, serverOp);
      case 'clear':
        return OTEngine.transformAgainstClear(clientOp, serverOp);
      default:
        return clientOp;
    }
  }

  static transformAgainstAdd(clientOp, serverOp) {
    // An add from server doesn't affect other operations (different elements)
    // Unless it's the same element ID (collision) - server wins
    if (clientOp.type === 'add' && clientOp.elementId === serverOp.elementId) {
      // Assign a new ID to avoid collision
      return {
        ...clientOp,
        elementId: `${clientOp.elementId}_c`,
        data: { ...clientOp.data, id: `${clientOp.elementId}_c` },
      };
    }
    return clientOp;
  }

  static transformAgainstDelete(clientOp, serverOp) {
    if (clientOp.elementId === serverOp.elementId) {
      if (clientOp.type === 'update' || clientOp.type === 'move') {
        // Element was deleted by server, client's update is void
        return { ...clientOp, type: 'noop' };
      }
      if (clientOp.type === 'delete') {
        // Both deleted - noop (idempotent delete)
        return { ...clientOp, type: 'noop' };
      }
    }
    return clientOp;
  }

  static transformAgainstUpdate(clientOp, serverOp) {
    if (clientOp.elementId === serverOp.elementId && clientOp.type === 'update') {
      // Both updating same element - DO NOT noop, merge data
      // Last-writer-wins on conflicting fields, but we merge non-conflicting ones
      // Server op has higher priority (was applied first)
      return {
        ...clientOp,
        data: OTEngine.mergeElementData(clientOp.data, serverOp.data),
        transformed: true,
      };
    }
    return clientOp;
  }

  static transformAgainstMove(clientOp, serverOp) {
    if (clientOp.elementId === serverOp.elementId && clientOp.type === 'move') {
      // Both moving same element - average the positions (graceful merge)
      const clientPos = clientOp.data || {};
      const serverPos = serverOp.data || {};

      return {
        ...clientOp,
        data: {
          ...clientPos,
          x: Math.round(((clientPos.x || 0) + (serverPos.x || 0)) / 2),
          y: Math.round(((clientPos.y || 0) + (serverPos.y || 0)) / 2),
        },
        transformed: true,
      };
    }
    return clientOp;
  }

  static transformAgainstClear(clientOp, serverOp) {
    // Server cleared canvas - almost all client ops become noops
    if (clientOp.type !== 'add') {
      return { ...clientOp, type: 'noop' };
    }
    return clientOp; // New adds after clear are fine
  }

  /**
   * Merge element data on conflict: keep server values for conflicting keys,
   * add client-only keys (non-destructive merge).
   */
  static mergeElementData(clientData, serverData) {
    if (!clientData) return serverData;
    if (!serverData) return clientData;

    // Server wins on structural properties, client wins on styling
    const serverKeys = new Set(['x', 'y', 'width', 'height', 'points', 'radius']);
    const merged = { ...serverData };

    for (const [key, value] of Object.entries(clientData)) {
      if (!serverKeys.has(key)) {
        merged[key] = value; // Keep client styling/metadata
      }
    }

    return merged;
  }

  /**
   * Validate operation structure
   */
  static validate(op) {
    if (!op || typeof op !== 'object') return false;
    if (!['add', 'update', 'delete', 'move', 'clear', 'noop'].includes(op.type)) return false;
    if (op.type !== 'clear' && op.type !== 'noop' && !op.elementId) return false;
    return true;
  }
}

module.exports = OTEngine;
