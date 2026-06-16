// State Management
let state = {
    releases: [],          // Raw list of individual updates
    filteredReleases: [],  // Filtered list based on search/category
    selectedUpdate: null,  // Currently selected update for tweeting
    activeCategory: 'all', // Selected category filter
    searchQuery: '',       // Active search term
    activeTemplate: 'announcement', // Active tweet template
    lastFetched: null      // Date/time of last successful fetch
};

// SVG Progress Ring Settings
const CIRCUMFERENCE = 2 * Math.PI * 12; // 2 * pi * r (r=12) -> ~75.4

// Initialize the Application
document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

function initApp() {
    // DOM Elements
    const btnRefresh = document.getElementById('btn-refresh');
    const btnRetry = document.getElementById('btn-retry');
    const searchInput = document.getElementById('search-input');
    const categoryFilters = document.getElementById('category-filters');
    const btnSendTweet = document.getElementById('btn-send-tweet');
    const btnCloseDrawer = document.getElementById('btn-close-drawer');
    const mobileOverlay = document.getElementById('mobile-drawer-overlay');

    // Fetch initial release notes
    fetchReleases();

    // Event Listeners
    btnRefresh.addEventListener('click', fetchReleases);
    btnRetry.addEventListener('click', fetchReleases);
    
    // Search listener (with a small debounce)
    let searchTimeout;
    searchInput.addEventListener('input', (e) => {
        clearTimeout(searchTimeout);
        state.searchQuery = e.target.value.toLowerCase().trim();
        searchTimeout = setTimeout(applyFilters, 150);
    });

    // Category filter click handler
    categoryFilters.addEventListener('click', (e) => {
        const filterItem = e.target.closest('.filter-item');
        if (!filterItem) return;

        // Update active class
        document.querySelectorAll('.filter-item').forEach(item => item.classList.remove('active'));
        filterItem.classList.add('active');

        // Update state and filter
        state.activeCategory = filterItem.dataset.category;
        applyFilters();
    });

    // Tweet Send handler
    // We bind it to document level or dynamically since mobile composer duplicates elements
    document.addEventListener('click', (e) => {
        if (e.target.closest('#btn-send-tweet') || e.target.closest('.btn-tweet')) {
            sendTweet();
        }
        
        // Chip selector for templates
        if (e.target.closest('.template-chips .chip')) {
            const chip = e.target.closest('.template-chips .chip');
            const chips = chip.parentElement.querySelectorAll('.chip');
            chips.forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            
            state.activeTemplate = chip.dataset.template;
            updateTweetComposerText();
        }
    });

    // Textarea input handler (to update char count dynamically)
    document.addEventListener('input', (e) => {
        if (e.target.id === 'tweet-textarea') {
            updateCharCount(e.target.value);
        }
    });

    // Mobile drawer actions
    if (btnCloseDrawer) {
        btnCloseDrawer.addEventListener('click', closeMobileDrawer);
    }
    if (mobileOverlay) {
        mobileOverlay.addEventListener('click', closeMobileDrawer);
    }

    // Set up SVG Progress Ring initially
    const circle = document.getElementById('progress-circle');
    if (circle) {
        circle.style.strokeDasharray = `${CIRCUMFERENCE} ${CIRCUMFERENCE}`;
        circle.style.strokeDashoffset = CIRCUMFERENCE;
    }
}

// Fetch Release Notes from backend API
async function fetchReleases() {
    const btnRefresh = document.getElementById('btn-refresh');
    const refreshIcon = document.getElementById('refresh-icon');
    const loadingState = document.getElementById('loading-state');
    const errorState = document.getElementById('error-state');
    const emptyState = document.getElementById('empty-state');
    const timelineContainer = document.getElementById('timeline-container');
    const statusText = document.getElementById('feed-status-text');

    // Spinner and loading state
    btnRefresh.disabled = true;
    refreshIcon.classList.add('spinning');
    loadingState.classList.remove('hidden');
    errorState.classList.add('hidden');
    emptyState.classList.add('hidden');
    timelineContainer.classList.add('hidden');

    try {
        const response = await fetch('/api/releases');
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        const data = await response.json();
        
        if (data.error) {
            throw new Error(data.error);
        }

        // Store updates in state
        state.releases = data.updates || [];
        state.lastFetched = new Date();
        
        // Update last fetched status text
        const timeString = state.lastFetched.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        statusText.textContent = `Last updated: Today at ${timeString}`;

        // Compute and render stats and timeline
        updateStats();
        applyFilters();

    } catch (error) {
        console.error("Failed to fetch release notes:", error);
        document.getElementById('error-message').textContent = `Error details: ${error.message}`;
        errorState.classList.remove('hidden');
        loadingState.classList.add('hidden');
        statusText.textContent = 'Last updated: Fetch failed';
    } finally {
        btnRefresh.disabled = false;
        refreshIcon.classList.remove('spinning');
        loadingState.classList.add('hidden');
    }
}

// Update Statistics on Sidebar
function updateStats() {
    const totalCount = state.releases.length;
    let counts = {
        Feature: 0,
        Issue: 0,
        Deprecation: 0,
        General: 0
    };

    // Calculate category counts
    state.releases.forEach(rel => {
        const cat = rel.category;
        if (counts.hasOwnProperty(cat)) {
            counts[cat]++;
        } else if (cat.toLowerCase().includes('feature')) {
            counts['Feature']++;
        } else if (cat.toLowerCase().includes('issue') || cat.toLowerCase().includes('fix') || cat.toLowerCase().includes('bug')) {
            counts['Issue']++;
        } else if (cat.toLowerCase().includes('deprecat')) {
            counts['Deprecation']++;
        } else {
            counts['General']++;
        }
    });

    // Update Sidebar elements
    document.getElementById('count-all').textContent = totalCount;
    document.getElementById('count-feature').textContent = counts.Feature;
    document.getElementById('count-issue').textContent = counts.Issue;
    document.getElementById('count-deprecation').textContent = counts.Deprecation;
    document.getElementById('count-general').textContent = counts.General;

    document.getElementById('stat-total').textContent = totalCount;

    // Latest Date
    if (totalCount > 0) {
        // Find latest date in dates (assuming chronological, otherwise find max)
        const dates = state.releases.map(r => r.date);
        const uniqueDates = [...new Set(dates)];
        document.getElementById('stat-latest-date').textContent = uniqueDates[0] || '-';
    } else {
        document.getElementById('stat-latest-date').textContent = '-';
    }
}

// Filter and Search Local Releases
function applyFilters() {
    const query = state.searchQuery;
    const category = state.activeCategory;

    state.filteredReleases = state.releases.filter(rel => {
        // Match category
        let categoryMatch = false;
        if (category === 'all') {
            categoryMatch = true;
        } else if (category === 'Feature') {
            categoryMatch = rel.category.toLowerCase().includes('feature');
        } else if (category === 'Issue') {
            categoryMatch = rel.category.toLowerCase().includes('issue') || rel.category.toLowerCase().includes('fix') || rel.category.toLowerCase().includes('bug');
        } else if (category === 'Deprecation') {
            categoryMatch = rel.category.toLowerCase().includes('deprecat');
        } else if (category === 'General') {
            categoryMatch = rel.category.toLowerCase().includes('general') || 
                           (!rel.category.toLowerCase().includes('feature') && 
                            !rel.category.toLowerCase().includes('issue') && 
                            !rel.category.toLowerCase().includes('fix') && 
                            !rel.category.toLowerCase().includes('bug') && 
                            !rel.category.toLowerCase().includes('deprecat'));
        }

        // Match Search Query
        let searchMatch = true;
        if (query) {
            const cleanText = rel.clean_text.toLowerCase();
            const dateText = rel.date.toLowerCase();
            const catText = rel.category.toLowerCase();
            searchMatch = cleanText.includes(query) || dateText.includes(query) || catText.includes(query);
        }

        return categoryMatch && searchMatch;
    });

    renderTimeline();
}

// Render the Timeline Cards
function renderTimeline() {
    const timelineContainer = document.getElementById('timeline-container');
    const emptyState = document.getElementById('empty-state');
    const updatesList = document.getElementById('updates-list');

    updatesList.innerHTML = '';

    if (state.filteredReleases.length === 0) {
        timelineContainer.classList.add('hidden');
        emptyState.classList.remove('hidden');
        return;
    }

    emptyState.classList.add('hidden');
    timelineContainer.classList.remove('hidden');

    state.filteredReleases.forEach(rel => {
        // Determine category CSS class
        let tagClass = 'tag-general';
        let iconClass = 'fa-solid fa-circle-info';
        const cat = rel.category.toLowerCase();
        
        if (cat.includes('feature')) {
            tagClass = 'tag-feature';
            iconClass = 'fa-solid fa-wand-magic-sparkles';
        } else if (cat.includes('issue') || cat.includes('fix') || cat.includes('bug')) {
            tagClass = 'tag-issue';
            iconClass = 'fa-solid fa-bug';
        } else if (cat.includes('deprecat')) {
            tagClass = 'tag-deprecation';
            iconClass = 'fa-solid fa-triangle-exclamation';
        }

        // Create update card
        const card = document.createElement('article');
        card.className = `update-card ${state.selectedUpdate && state.selectedUpdate.id === rel.id ? 'selected' : ''}`;
        card.dataset.id = rel.id;
        
        card.innerHTML = `
            <div class="card-header">
                <div class="card-meta-left">
                    <span class="category-tag ${tagClass}"><i class="${iconClass}"></i> ${rel.category}</span>
                    <span class="card-date">${rel.date}</span>
                </div>
                <div class="card-actions-right">
                    <a href="${rel.link}" target="_blank" class="btn-card-link" title="Open Official Release Note link" onclick="event.stopPropagation();">
                        <i class="fa-solid fa-arrow-up-right-from-square"></i>
                    </a>
                </div>
            </div>
            <div class="card-body">
                ${rel.content}
            </div>
            <div class="card-footer">
                <button class="btn btn-secondary btn-select-share">
                    <i class="fa-brands fa-x-twitter"></i> Select to Tweet
                </button>
            </div>
        `;

        // Card select click listener
        card.addEventListener('click', () => {
            selectUpdateCard(rel);
        });

        updatesList.appendChild(card);
    });
}

// Select a Release Note Card
function selectUpdateCard(update) {
    state.selectedUpdate = update;
    
    // Highlight Card in UI
    document.querySelectorAll('.update-card').forEach(card => {
        if (card.dataset.id === update.id) {
            card.classList.add('selected');
            const shareBtn = card.querySelector('.btn-select-share');
            if (shareBtn) {
                shareBtn.innerHTML = '<i class="fa-solid fa-check"></i> Selected';
            }
        } else {
            card.classList.remove('selected');
            const shareBtn = card.querySelector('.btn-select-share');
            if (shareBtn) {
                shareBtn.innerHTML = '<i class="fa-brands fa-x-twitter"></i> Select to Tweet';
            }
        }
    });

    // Update Composer Sidebar View
    const inactiveBody = document.getElementById('composer-body-inactive');
    const activeBody = document.getElementById('composer-body-active');
    
    if (inactiveBody) inactiveBody.classList.add('hidden');
    if (activeBody) activeBody.classList.remove('hidden');

    // Update selected meta
    const selectedBadge = document.getElementById('selected-badge');
    const selectedDate = document.getElementById('selected-date');
    const tweetPreviewUrl = document.getElementById('tweet-preview-url');

    if (selectedBadge) {
        selectedBadge.textContent = update.category;
        selectedBadge.className = 'meta-value badge';
        
        const cat = update.category.toLowerCase();
        if (cat.includes('feature')) selectedBadge.classList.add('bg-feature');
        else if (cat.includes('issue') || cat.includes('fix') || cat.includes('bug')) selectedBadge.classList.add('bg-issue');
        else if (cat.includes('deprecat')) selectedBadge.classList.add('bg-deprecation');
        else selectedBadge.classList.add('bg-general');
    }
    if (selectedDate) selectedDate.textContent = update.date;
    if (tweetPreviewUrl && update.link) {
        try {
            const urlObj = new URL(update.link);
            tweetPreviewUrl.textContent = urlObj.hostname;
        } catch (e) {
            tweetPreviewUrl.textContent = 'docs.cloud.google.com';
        }
    }

    // Populate initial text based on active template chip
    updateTweetComposerText();

    // Check screen width for mobile drawer
    if (window.innerWidth <= 1024) {
        openMobileDrawer();
    }
}

// Generate Tweet Text based on Selected Template
function generateTweetText(text, link, date, category, templateType) {
    let prefix = "";
    let suffix = ` ${link}`;
    
    if (templateType === 'announcement') {
        prefix = `📢 New BigQuery ${category} (${date}):\n\n`;
    } else if (templateType === 'summary') {
        prefix = `⚡ BigQuery Update:\n`;
    } else if (templateType === 'quote') {
        prefix = `“`;
        suffix = `”\n\n- BigQuery Release Notes (${date}) ${link}`;
    }
    
    // Max characters allowed for the main text body:
    // Total 280 minus prefix length and suffix length.
    const maxTextLen = 280 - prefix.length - suffix.length;
    
    let tweetText = text;
    if (tweetText.length > maxTextLen) {
        tweetText = tweetText.substring(0, maxTextLen - 3) + "...";
    }
    
    return `${prefix}${tweetText}${suffix}`;
}

// Update Composer Textarea
function updateTweetComposerText() {
    if (!state.selectedUpdate) return;
    
    const textarea = document.getElementById('tweet-textarea');
    const tweetText = generateTweetText(
        state.selectedUpdate.clean_text,
        state.selectedUpdate.link,
        state.selectedUpdate.date,
        state.selectedUpdate.category,
        state.activeTemplate
    );
    
    if (textarea) {
        textarea.value = tweetText;
        updateCharCount(tweetText);
    }
}

// Calculate and visualizes Character Counts
function updateCharCount(text) {
    const countText = document.getElementById('char-count-text');
    const circle = document.getElementById('progress-circle');
    const btnSend = document.getElementById('btn-send-tweet');
    
    const count = text.length;
    const remaining = 280 - count;
    
    // Update text counter
    if (countText) {
        countText.textContent = remaining;
        
        countText.classList.remove('warning', 'danger');
        if (remaining <= 20 && remaining > 0) {
            countText.classList.add('warning');
        } else if (remaining <= 0) {
            countText.classList.add('danger');
        }
    }

    // Update Progress Ring SVG
    if (circle) {
        const percent = Math.min(100, (count / 280) * 100);
        const offset = CIRCUMFERENCE - (percent / 100) * CIRCUMFERENCE;
        circle.style.strokeDashoffset = offset;

        // Change color based on remaining chars
        circle.style.stroke = '#1d9bf0'; // Twitter blue
        if (remaining <= 20 && remaining > 0) {
            circle.style.stroke = '#f59e0b'; // Yellow/warning
        } else if (remaining <= 0) {
            circle.style.stroke = '#ef4444'; // Red/danger
        }
    }

    // Disable Tweet Button if empty or over limit
    if (btnSend) {
        btnSend.disabled = (count === 0 || remaining < 0);
    }
    
    // Update mobile drawer elements too if active
    const mobileBtnSend = document.querySelector('.mobile-drawer .btn-tweet');
    const mobileCountText = document.querySelector('.mobile-drawer .char-count');
    const mobileCircle = document.querySelector('.mobile-drawer #progress-circle');
    const mobileTextarea = document.querySelector('.mobile-drawer #tweet-textarea');
    
    if (mobileBtnSend) mobileBtnSend.disabled = (count === 0 || remaining < 0);
    if (mobileCountText) {
        mobileCountText.textContent = remaining;
        mobileCountText.classList.remove('warning', 'danger');
        if (remaining <= 20 && remaining > 0) mobileCountText.classList.add('warning');
        else if (remaining <= 0) mobileCountText.classList.add('danger');
    }
    if (mobileCircle) {
        const percent = Math.min(100, (count / 280) * 100);
        const offset = CIRCUMFERENCE - (percent / 100) * CIRCUMFERENCE;
        mobileCircle.style.strokeDashoffset = offset;
        mobileCircle.style.stroke = '#1d9bf0';
        if (remaining <= 20 && remaining > 0) mobileCircle.style.stroke = '#f59e0b';
        else if (remaining <= 0) mobileCircle.style.stroke = '#ef4444';
    }
    // Sync textarea text if user edits in drawer
    if (mobileTextarea && mobileTextarea.value !== text) {
        mobileTextarea.value = text;
    }
    // Sync sidebar textarea text if user edits in drawer
    const sidebarTextarea = document.getElementById('tweet-textarea');
    if (sidebarTextarea && sidebarTextarea.value !== text) {
        sidebarTextarea.value = text;
    }
}

// Open Twitter Share Intent in new window
function sendTweet() {
    let text = '';
    
    // Get text from whatever composer is active (sidebar or mobile drawer)
    const mobileTextarea = document.querySelector('.mobile-drawer #tweet-textarea');
    const sidebarTextarea = document.getElementById('tweet-textarea');
    
    if (mobileTextarea && window.getComputedStyle(document.getElementById('mobile-drawer')).transform !== 'none') {
        text = mobileTextarea.value;
    } else if (sidebarTextarea) {
        text = sidebarTextarea.value;
    }

    if (!text) return;

    const shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
    window.open(shareUrl, '_blank', 'noopener,noreferrer');
}

// Responsive Bottom Sheet Drawer for mobile sharing
function openMobileDrawer() {
    const drawer = document.getElementById('mobile-drawer');
    const overlay = document.getElementById('mobile-drawer-overlay');
    const placeholder = document.getElementById('drawer-content-placeholder');
    const activeSidebarBody = document.getElementById('composer-body-active');

    if (!drawer || !overlay || !placeholder || !activeSidebarBody) return;

    // Clone the active composer body into mobile drawer
    placeholder.innerHTML = activeSidebarBody.innerHTML;
    
    // Fix textareas in clones because value attribute doesn't copy automatically
    const origTextarea = activeSidebarBody.querySelector('textarea');
    const cloneTextarea = placeholder.querySelector('textarea');
    if (origTextarea && cloneTextarea) {
        cloneTextarea.value = origTextarea.value;
    }

    // Re-register local event listeners inside mobile drawer
    // The chips in the clone:
    const chips = placeholder.querySelectorAll('.template-chips .chip');
    chips.forEach(chip => {
        chip.addEventListener('click', (e) => {
            chips.forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            
            // Sync with sidebar chips
            const sideChips = activeSidebarBody.querySelectorAll('.template-chips .chip');
            sideChips.forEach(sc => {
                if (sc.dataset.template === chip.dataset.template) {
                    sc.classList.add('active');
                } else {
                    sc.classList.remove('active');
                }
            });
            
            state.activeTemplate = chip.dataset.template;
            updateTweetComposerText();
        });
    });

    const cloneTextareaInput = placeholder.querySelector('#tweet-textarea');
    if (cloneTextareaInput) {
        cloneTextareaInput.addEventListener('input', (e) => {
            updateCharCount(e.target.value);
        });
    }

    // Open bottom drawer
    overlay.classList.add('active');
    drawer.classList.add('active');
}

function closeMobileDrawer() {
    const drawer = document.getElementById('mobile-drawer');
    const overlay = document.getElementById('mobile-drawer-overlay');

    if (drawer) drawer.classList.remove('active');
    if (overlay) overlay.classList.remove('active');
}
