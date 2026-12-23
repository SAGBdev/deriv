<script lang="ts">
	import { announcer } from '#lib/a11y/announcer.svelte.ts';
</script>

<div class="sr-only" role="status" aria-live="polite" aria-atomic="true">
	{announcer.politeMessage}
</div>
<div class="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
	{announcer.assertiveMessage}
</div>

<style>
	.sr-only {
		position: fixed;
	}
</style>
