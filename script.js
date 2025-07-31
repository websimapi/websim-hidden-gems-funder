import React from 'react';
import ReactDOM from 'react-dom/client';

const { useState, useEffect, useSyncExternalStore } = React;

const room = new WebsimSocket();

const PROJECT_FINDER_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const MIN_REVISION_COUNT = 50;
const COLLECTION_TYPE = 'gem_projects_v2';

// --- AI Project Analysis ---
async function isProjectHiddenGem(project) {
    if (!project || !project.id || !project.current_version) {
        return false;
    }

    try {
        const response = await fetch(`/api/v1/projects/${project.id}/revisions/${project.current_version}/html`);
        if (!response.ok) {
            console.error(`Failed to fetch HTML for project ${project.id}`);
            return false;
        }
        const html = await response.text();

        const completion = await websim.chat.completions.create({
            messages: [{
                role: "system",
                content: `You are an expert project analyst. Your task is to determine if a website is a "hidden gem" with good features, based on its HTML.
                Look for signs of complex interactivity, unique concepts, or significant effort (e.g., use of JavaScript, APIs, multiplayer features, custom styling).
                Simple static pages or basic templates are not hidden gems.
                Respond with only a JSON object with a single boolean key "isGem".`
            }, {
                role: "user",
                content: `Analyze this HTML: ${html.substring(0, 15000)}` // Truncate to avoid being too long
            }],
            json: true,
        });

        const result = JSON.parse(completion.content);
        return result.isGem === true;

    } catch (error) {
        console.error('Error analyzing project with AI:', error);
        return false;
    }
}

// --- Background Project Finder ---
async function projectFinder() {
    console.log("Starting project finder...");
    try {
        const response = await fetch(`/api/v1/feed/posts?sort=latest&limit=50`);
        if (!response.ok) {
            console.error("Failed to fetch latest projects.");
            return;
        }
        const { comments } = await response.json();
        
        const existingGems = room.collection(COLLECTION_TYPE).getList();
        const existingProjectIds = new Set(existingGems.map(gem => gem.projectId));
        
        console.log(`Found ${comments.data.length} projects to check.`);

        for (const post of comments.data) {
            const project = post.comment?.card_data?.project;

            if (!project || existingProjectIds.has(project.id)) {
                continue;
            }
            
            if (project.current_version >= MIN_REVISION_COUNT) {
                console.log(`Project ${project.id} is a candidate with ${project.current_version} revisions. Analyzing with AI...`);
                const isGem = await isProjectHiddenGem(project);

                if (isGem) {
                    console.log(`AI identified project ${project.id} as a hidden gem! Adding to database.`);
                    await room.collection(COLLECTION_TYPE).create({
                        projectId: project.id,
                        title: project.title,
                        thumbnailUrl: `https://images.websim.com/v1/site/${project.site_id}/600`,
                        creatorUsername: project.created_by.username,
                        projectUrl: `https://websim.com/p/${project.id}`
                    });
                }
            }
        }
    } catch (error) {
        console.error("Error in project finder:", error);
    }
    console.log("Project finder finished run.");
}

// --- React Components ---

function ProjectCard({ project, onClick }) {
    return (
        <div className="project-card" onClick={() => onClick(project)}>
            <img src={project.thumbnailUrl} alt={project.title} />
            <div className="project-info">
                <h3>{project.title || 'Untitled Project'}</h3>
                <p>
                    <img className="avatar" src={`https://images.websim.com/avatar/${project.creatorUsername}`} alt={project.creatorUsername} />
                    <span>@{project.creatorUsername}</span>
                </p>
            </div>
        </div>
    );
}

function ProjectGallery({ projects, onProjectClick }) {
    if (!projects || projects.length === 0) {
        return <div className="loading-indicator">Searching for hidden gems...</div>;
    }
    // Newest first
    const sortedProjects = [...projects].reverse();
    return (
        <div className="gallery">
            {sortedProjects.map(p => <ProjectCard key={p.id} project={p} onClick={onProjectClick} />)}
        </div>
    );
}

function ProjectViewer({ project, onClose }) {
    if (!project) return null;

    return (
        <div className="project-viewer-overlay" onClick={onClose}>
            <div className="project-viewer-content" onClick={(e) => e.stopPropagation()}>
                <button className="close-button" onClick={onClose}>&times;</button>
                <iframe className="project-viewer-iframe" src={project.projectUrl} title={project.title}></iframe>
                <div className="tip-overlay">
                    Tip in comments section to help support this project ~ Always confirm Receiver username!
                </div>
            </div>
        </div>
    );
}

function App() {
    const gemProjects = useSyncExternalStore(
        room.collection(COLLECTION_TYPE).subscribe,
        room.collection(COLLECTION_TYPE).getList
    );
    
    const [selectedProject, setSelectedProject] = useState(null);

    useEffect(() => {
        // Run once on load, then set an interval.
        // The immediate call ensures we don't wait 5 minutes for the first run.
        projectFinder(); 
        const intervalId = setInterval(projectFinder, PROJECT_FINDER_INTERVAL_MS);
        
        // Cleanup interval on component unmount
        return () => clearInterval(intervalId);
    }, []);

    const handleProjectClick = (project) => {
        setSelectedProject(project);
    };

    const handleCloseViewer = () => {
        setSelectedProject(null);
    };

    return (
        <>
            <div className="header">
                <h1>Hidden Gems Funder</h1>
                <p>This site uses AI to discover promising new projects with high revision counts. Click a project to view it, and consider supporting the creator with a tip in their comments section!</p>
            </div>
            <ProjectGallery projects={gemProjects} onProjectClick={handleProjectClick} />
            <ProjectViewer project={selectedProject} onClose={handleCloseViewer} />
        </>
    );
}

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<App />);