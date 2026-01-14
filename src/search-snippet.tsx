import {
	Action,
	ActionPanel,
	Detail,
	Icon,
	List,
	Toast,
	showToast,
} from "@vicinae/api";
import { useState, useEffect } from "react";
import GitLabAPI, { type GitLabSnippet } from "./gitlab-api";

export default function SearchSnippets() {
	const [snippets, setSnippets] = useState<GitLabSnippet[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [searchText, setSearchText] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [currentUsername, setCurrentUsername] = useState<string | null>(null);

	useEffect(() => {
		loadSnippets();
	}, []);

	async function loadSnippets(forceRefresh = false) {
		setIsLoading(true);
		setError(null);

		try {
			const api = new GitLabAPI();
			const [allSnippets, currentUser] = await Promise.all([
				api.getAllSnippets(forceRefresh),
				api.getCurrentUser(),
			]);
			setSnippets(allSnippets);
			setCurrentUsername(currentUser.username);

			if (forceRefresh) {
				showToast({
					style: Toast.Style.Success,
					title: "Snippets refreshed",
				});
			}
		} catch (err) {
			const errorMessage =
				err instanceof Error ? err.message : "Failed to load snippets";
			setError(errorMessage);
			showToast({
				style: Toast.Style.Failure,
				title: "Error loading snippets",
				message: errorMessage,
			});
		} finally {
			setIsLoading(false);
		}
	}

	async function refreshSnippets() {
		await loadSnippets(true);
	}

	const filteredSnippets = snippets.filter((snippet) => {
		if (!searchText) return true;

		const lowerQuery = searchText.toLowerCase();
		const titleMatch = snippet.title?.toLowerCase().includes(lowerQuery);
		const fileNameMatch = snippet.file_name
			?.toLowerCase()
			.includes(lowerQuery);
		const descriptionMatch = snippet.description
			?.toLowerCase()
			.includes(lowerQuery);

		return titleMatch || fileNameMatch || descriptionMatch;
	});

	const userSnippets = filteredSnippets.filter((s) => !s.project_id);
	const projectSnippets = filteredSnippets.filter((s) => s.project_id);

	return (
		<List
			isLoading={isLoading}
			searchBarPlaceholder="Search snippets by title, filename, or description..."
			onSearchTextChange={setSearchText}
			throttle
			actions={
				<ActionPanel>
					<Action
						title="Refresh Snippets"
						icon={Icon.ArrowClockwise}
						onAction={refreshSnippets}
						shortcut={{ modifiers: ["cmd"], key: "r" }}
					/>
				</ActionPanel>
			}
		>
			{error ? (
				<List.EmptyView
					icon={Icon.Warning}
					title="Error Loading Snippets"
					description={error}
				/>
			) : (
				<>
					{userSnippets.length > 0 && (
						<List.Section title="My Snippets" subtitle={`${userSnippets.length}`}>
							{userSnippets.map((snippet) => (
								<SnippetItem
									key={`user-${snippet.id}`}
									snippet={snippet}
									onRefresh={refreshSnippets}
									currentUsername={currentUsername}
								/>
							))}
						</List.Section>
					)}

					{projectSnippets.length > 0 && (
						<List.Section
							title="Project Snippets"
							subtitle={`${projectSnippets.length}`}
						>
							{projectSnippets.map((snippet, index) => (
								<SnippetItem
									key={`project-${snippet.project_id}-${snippet.id}-${index}`}
									snippet={snippet}
									onRefresh={refreshSnippets}
									currentUsername={currentUsername}
								/>
							))}
						</List.Section>
					)}
				</>
			)}
		</List>
	);
}

function SnippetItem({
	snippet,
	onRefresh,
	currentUsername,
}: {
	snippet: GitLabSnippet;
	onRefresh: () => void;
	currentUsername: string | null;
}) {
	const formatDate = (dateString: string) => {
		const date = new Date(dateString);
		return date.toLocaleDateString("de-DE", {
			year: "numeric",
			month: "short",
			day: "numeric",
		});
	};

	const visibilityIcon =
		snippet.visibility === "public"
			? Icon.Globe
			: snippet.visibility === "internal"
				? Icon.Building
				: Icon.Lock;

	const isOwnSnippet = currentUsername === snippet.author.username;

	return (
		<List.Item
			title={snippet.title}
			subtitle={snippet.file_name}
			icon={visibilityIcon}
			accessories={
				isOwnSnippet
					? [
							{
								icon: Icon.Person,
								tooltip: "My Snippet",
							},
							{
								text: snippet.author.name,
							},
						]
					: [
							{
								text: snippet.author.name,
							},
						]
			}
			actions={
				<ActionPanel>
					<Action.Push
						title="Show Details"
						icon={Icon.Eye}
						target={<SnippetDetail snippet={snippet} onRefresh={onRefresh} />}
					/>
					<Action.OpenInBrowser title="Open in GitLab" url={snippet.web_url} />
					<Action.OpenInBrowser
						title="View Raw"
						url={snippet.raw_url}
						shortcut={{ modifiers: ["cmd"], key: "o" }}
					/>
					<Action.CopyToClipboard
						title="Copy URL"
						content={snippet.web_url}
						shortcut={{ modifiers: ["cmd"], key: "c" }}
					/>
					<Action.CopyToClipboard
						title="Copy Raw URL"
						content={snippet.raw_url}
						shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
					/>
					<Action
						title="Refresh Snippets"
						icon={Icon.ArrowClockwise}
						onAction={onRefresh}
						shortcut={{ modifiers: ["cmd"], key: "r" }}
					/>
				</ActionPanel>
			}
		/>
	);
}

function SnippetDetail({
	snippet,
	onRefresh,
}: {
	snippet: GitLabSnippet;
	onRefresh: () => void;
}) {
	const formatDate = (dateString: string) => {
		const date = new Date(dateString);
		return date.toLocaleDateString("de-DE", {
			year: "numeric",
			month: "short",
			day: "numeric",
		});
	};

	const visibilityIcon =
		snippet.visibility === "public"
			? Icon.Globe
			: snippet.visibility === "internal"
				? Icon.Building
				: Icon.Lock;

	return (
		<Detail
			markdown={snippet.description || "*No description*"}
			metadata={
				<Detail.Metadata>
					<Detail.Metadata.Label
						title="Title"
						text={snippet.title}
					/>
					<Detail.Metadata.Label
						title="Filename"
						text={snippet.file_name}
					/>
					<Detail.Metadata.Label
						title="Visibility"
						text={snippet.visibility}
						icon={visibilityIcon}
					/>
					<Detail.Metadata.Separator />
					<Detail.Metadata.Label
						title="Author"
						text={snippet.author.name}
						icon={Icon.Person}
					/>
					<Detail.Metadata.Label
						title="Username"
						text={`@${snippet.author.username}`}
					/>
					<Detail.Metadata.Separator />
					<Detail.Metadata.Label
						title="Created"
						text={formatDate(snippet.created_at)}
					/>
					<Detail.Metadata.Label
						title="Updated"
						text={formatDate(snippet.updated_at)}
					/>
					{snippet.project_id && (
						<>
							<Detail.Metadata.Separator />
							<Detail.Metadata.Label
								title="Project ID"
								text={String(snippet.project_id)}
							/>
						</>
					)}
					<Detail.Metadata.Separator />
					<Detail.Metadata.Link
						title="View in GitLab"
						target={snippet.web_url}
						text="Open"
					/>
				</Detail.Metadata>
			}
			actions={
				<ActionPanel>
					<Action.OpenInBrowser title="Open in GitLab" url={snippet.web_url} />
					<Action.OpenInBrowser
						title="View Raw"
						url={snippet.raw_url}
						shortcut={{ modifiers: ["cmd"], key: "o" }}
					/>
					<Action.CopyToClipboard
						title="Copy URL"
						content={snippet.web_url}
						shortcut={{ modifiers: ["cmd"], key: "c" }}
					/>
					<Action.CopyToClipboard
						title="Copy Raw URL"
						content={snippet.raw_url}
						shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
					/>
					<Action
						title="Refresh Snippets"
						icon={Icon.ArrowClockwise}
						onAction={onRefresh}
						shortcut={{ modifiers: ["cmd"], key: "r" }}
					/>
				</ActionPanel>
			}
		/>
	);
}