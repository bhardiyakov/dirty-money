// ============================================================================
// Stencil — o estado do stencil para o desenho de UMA malha (o Babylon 6 não tem stencil por material): liga antes dela desenhar e
// devolve o estado anterior depois. Usado pela sombra projetada do personagem (Char3D._shadowBuild): cada pixel do chão escurece uma
// vez só. (A antiga silhueta dourada do 2,5D — XRaySilhouette — saiu do jogo: ele é 3D de ponta a ponta.)
// ============================================================================

class Stencil {
	static set(mesh, func, ref, pass) {
		const eng = mesh.getScene().getEngine();
		let s = null;
		mesh.onBeforeRenderObservable.add(() => {
			s = [eng.getStencilBuffer(), eng.getStencilFunction(), eng.getStencilFunctionReference(), eng.getStencilFunctionMask(), eng.getStencilOperationPass(), eng.getStencilMask()];
			eng.setStencilBuffer(true); eng.setStencilMask(0xff); eng.setStencilFunctionMask(0xff);
			eng.setStencilFunction(func); eng.setStencilFunctionReference(ref); eng.setStencilOperationPass(pass);
		});
		mesh.onAfterRenderObservable.add(() => {
			if (!s) return;
			eng.setStencilBuffer(s[0]); eng.setStencilFunction(s[1]); eng.setStencilFunctionReference(s[2]); eng.setStencilFunctionMask(s[3]); eng.setStencilOperationPass(s[4]); eng.setStencilMask(s[5]);
			s = null;
		});
	}
}
