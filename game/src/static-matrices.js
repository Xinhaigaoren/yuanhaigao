// The exported campus stays fixed; the player, live doors and lights are separate
// scene roots. Three still walks children when only matrixAutoUpdate is disabled.
export function cacheStaticMatrices(root) {
    root.updateMatrixWorld(true);
    const update = root.updateMatrixWorld;
    const local = root.matrix.clone();
    let parent = root.parent;
    const parentWorld = (parent?.matrixWorld || root.matrixWorld).clone();
    const fixed = [];

    // A new or reparented child may animate. Return this tree to Three's normal
    // automatic updates if its topology changes, including for the detached nodes.
    function resumeUpdates() {
        root.updateMatrixWorld = update;
        root.matrixWorldNeedsUpdate = true;
        for (const node of fixed) {
            node.removeEventListener('childadded', resumeUpdates);
            node.removeEventListener('childremoved', resumeUpdates);
        }
        fixed.length = 0;
    }
    root.traverse(node => {
        fixed.push(node);
        node.addEventListener('childadded', resumeUpdates);
        node.addEventListener('childremoved', resumeUpdates);
    });

    root.updateMatrixWorld = function (force) {
        const dirty = this.matrixWorldNeedsUpdate;
        if (this.matrixAutoUpdate) this.updateMatrix();
        if (force || dirty || this.parent !== parent || !local.equals(this.matrix) ||
            (this.parent && !parentWorld.equals(this.parent.matrixWorld))) {
            update.call(this, true);
            local.copy(this.matrix);
            parent = this.parent;
            if (parent) parentWorld.copy(parent.matrixWorld);
        } else {
            this.matrixWorldNeedsUpdate = false;
        }
    };
}
